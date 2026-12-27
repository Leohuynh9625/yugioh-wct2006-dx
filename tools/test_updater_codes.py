"""Run the real merge in a scratch directory. No network or game files required."""
import io
import json
import sys
import tempfile
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import updater

old, code = 101402092, 13068112
name = "Angelechy Strategy Score"
local = dict(id=old, artId=old, name=name, frameType="spell", isUnreleased=True)
entry = dict(id=code, name=name, type="Spell Card")
assert updater._match_import_codes([local], [entry]) == {old: code}
assert not updater._match_import_codes([local], [entry, dict(entry, id=1)])
assert not updater._match_import_codes([local], [dict(entry, type="Trap Card")])
assert not updater._match_import_codes([local, dict(id=code, name="Other")], [entry])
with patch.object(updater, "_http_get_bytes", side_effect=TimeoutError()):
    assert updater._refresh_import_codes([local]) == 0

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    catalog = root / "all_cards.json"
    catalog.write_text(json.dumps([local]))
    bundle = root / "ocg_cards_full.json"
    bundle.write_text(json.dumps({"cards": {str(old): {"code": old}}, "romIdToOcgCode": {}}))
    with zipfile.ZipFile(root / "ocg_scripts.zip","w") as z:
        z.writestr(f"c{old}.lua", "-- original")

    def fetch(url, timeout):
        if url == updater.SCRIPTS_ZIP_URL:
            buf = io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:
                z.writestr("scripts/utility.lua", "-- framework")
                if has_script:
                    z.writestr(f"scripts/official/c{code}.lua", "-- released")
            return buf.getvalue()
        if url in updater.BANLIST_URLS.values():
            return b"!Test\n"
        return json.dumps({"data":[entry]}).encode()

    for cdb, has_script in [(False,False),(True,False),(True,True),(True,True)]:
        rows = {code:(code,3,0,0,2,0,0,0,0,0,0)} if cdb else {}
        texts = {code:(code,name,"Example")} if cdb else {}
        mgr = updater.UpdateManager()
        with patch.object(mgr, "_collect_eligible_cdb", return_value=(rows,texts,set())), \
                patch.object(updater, "_http_get_bytes", side_effect=fetch):
            mgr._run_apply_update(root,True,None)
        job = mgr.get_job_snapshot()
        assert job["phase"] == "done", job
        card, = json.loads(catalog.read_text(encoding="utf8"))
        assert card["id"] == old and card["importCode"] == code
        raw = json.loads(bundle.read_text(encoding="utf8"))
        assert raw["romIdToOcgCode"] == ({str(old):code} if has_script else {})
        assert str(old) in raw["cards"]
        with zipfile.ZipFile(root / "ocg_scripts.zip") as z:
            assert z.read(f"c{old}.lua") == b"-- original"
            if has_script:
                assert z.read(f"c{code}.lua") == b"-- released"
        assert not (root/"player_profile.json").exists()
print("PASS optional passcodes, missing Lua, stable IDs, script retention and repeated updates")
