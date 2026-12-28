"""Offline tests for public art codes, daily updates and publication failures."""
import io
import json
import sys
import tempfile
import threading
import urllib.error
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
import updater

old, code = 100200293, 67676619
card = dict(id=old, artId=old, name="Assault Lion", importCode=code, frameType="effect", isUnreleased=True)
assert updater.artwork_id(card) == code
assert updater.artwork_id(dict(card, importCode=None)) == old
assert updater.artwork_id(dict(card, artId=34567)) == 34567

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    full, crop = root/"full", root/"crop"
    image = b"\xff\xd8" + bytes(600)
    with patch.multiple(server, CARDS_BY_ID={old:card}, CARDS_DATA=[card], VALID_ART_IDS={old},
                        CACHE_FULL_DIR=full, CACHE_CROP_DIR=crop, BUNDLE_FULL_DIR=root,
                        BUNDLE_CROP_DIR=root, ART_RETRY_AFTER={}), patch("urllib.request.urlopen") as get:
        get.return_value = io.BytesIO(image)
        server._prefetch_releases()
        assert get.call_args.args[0].full_url.endswith(f"/{code}.jpg")
        assert (full/f"{code}.jpg").read_bytes() == image
        assert server.fetch_or_get_art("full",old) == (image,"image/jpeg")
        assert get.call_count == 1
        get.side_effect = urllib.error.HTTPError("test",404,"missing",{},None)
        for _ in range(2):
            assert server.fetch_or_get_art("crop",old)[1] == "image/svg+xml"
        assert get.call_count == 2
        assert not (crop/f"{code}.jpg").exists()
        server.ART_RETRY_AFTER.clear()
        get.side_effect = None
        get.return_value = io.BytesIO(image)
        assert server.fetch_or_get_art("crop",old)[0] == image
        assert (crop/f"{code}.jpg").exists()
        assert updater.UpdateManager().get_status([card],full,root,root)["artRemaining"] == 0

        # 9-digit prerelease card without 8-digit importCode (e.g. 101403030):
        # if CDN serves full JPEG while crop is 404, crop renders an SVG framing the real full JPEG!
        pre9 = dict(id=101403030, artId=101403030, name="The Sun God of Darkness - The Winged Dragon of Ra", frameType="fusion", isUnreleased=True)
        server.CARDS_BY_ID[101403030] = pre9
        def crop_404_full_200(req, timeout=12):
            if "cards_cropped" in req.full_url:
                raise urllib.error.HTTPError(req.full_url, 404, "missing", {}, None)
            return io.BytesIO(image)
        get.reset_mock()
        get.side_effect = crop_404_full_200
        crop_body, crop_mime = server.fetch_or_get_art("crop", 101403030)
        assert crop_mime == "image/svg+xml" and b"data:image/jpeg;base64," in crop_body
        assert (full / "101403030.jpg").exists() and not (crop / "101403030.jpg").exists()

    # One temporary code and one PRE with an existing 8-digit code.
    other = dict(id=55556666,artId=55556666,name="Same code",frameType="spell",isUnreleased=True)
    catalog = root/"all_cards.json"
    catalog.write_text(json.dumps([card,other]))
    bundle = root/"ocg_cards_full.json"
    bundle.write_text('{"cards":{},"romIdToOcgCode":{}}')
    rows = {code:(code,3,0,0,33,1000,1000,4,1,1,0),
            55556666:(55556666,3,0,0,2,0,0,0,0,0,0)}
    texts = {code:(code,card["name"],"Updated"),55556666:(55556666,other["name"],"Updated")}
    arc = io.BytesIO()
    with zipfile.ZipFile(arc,"w") as z:
        z.writestr("scripts/utility.lua","-- test")
        for cid in rows:
            z.writestr(f"scripts/official/c{cid}.lua","-- test")
    def fetch(url,timeout):
        if url == updater.SCRIPTS_ZIP_URL:
            return arc.getvalue()
        return b"!Test\n11111111 1\n"

    mgr = updater.UpdateManager()
    with patch.object(mgr,"_collect_eligible_cdb",return_value=(rows,texts,set())), \
            patch.object(updater,"_http_get_bytes",side_effect=fetch):
        lock = threading.RLock()
        mgr._run_apply_update(root,True,None,publish_lock=lock,automatic=True)
        assert mgr.get_job_snapshot()["phase"]=="done", mgr.get_job_snapshot()
        installed=json.loads(catalog.read_text())
        assert [c["id"] for c in installed]==[old,55556666]
        assert all(not updater._is_prerelease_card(c) for c in installed)
        assert json.loads(bundle.read_text())["romIdToOcgCode"]=={str(old):code}
        assert mgr.start_apply_update(root, True, None, automatic=True)["skipped"]
        assert mgr.check_updates(root,installed,True)["newCardsCount"]==0
        before={p:p.read_bytes() for p in root.iterdir() if p.is_file()}
        def fail():
            raise RuntimeError("test reload failure")
        mgr._run_apply_update(root,True,fail,publish_lock=lock,automatic=True)
        assert mgr.get_job_snapshot()["phase"]=="error"
        assert all(p.read_bytes()==value for p,value in before.items())
        server.SERVER_STOPPING.set()
        try:
            mgr._run_apply_update(root,True,None,server._prepare_publish,lock,True)
            assert mgr.get_job_snapshot()["phase"]=="error"
            assert all(p.read_bytes()==value for p,value in before.items())
        finally:
            server.SERVER_STOPPING.clear()
        with patch.object(mgr,"_collect_eligible_cdb",side_effect=TimeoutError("offline")):
            mgr._run_apply_update(root,True,None,publish_lock=lock,automatic=True)
        assert mgr.get_job_snapshot()["phase"]=="error"
        assert all(p.read_bytes()==value for p,value in before.items())
        assert not (root/"player_profile.json").exists()
print("PASS art mapping, cache, missing images, same-code release, daily throttle, rollback, shutdown and offline")
