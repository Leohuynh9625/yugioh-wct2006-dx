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

# Renamed prerelease matching via beta_id / beta_name and monster 6-stat signature
renamed_pre = dict(
    id=101403001, artId=101403001, name="The Sun God's Poet - Helpoemer",
    frameType="effect", attribute="DARK", race="Fiend", level=5, atk=2000, **{"def": 1400},
    isUnreleased=True,
)
renamed_entry = dict(
    id=82951145, name="Helpoemer, Chanter of the Sun God", type="Effect Monster",
    attribute="DARK", race="Fiend", level=5, atk=2000, **{"def": 1400},
    misc_info=[dict(beta_id=101403001, beta_name="The Sun God's Poet - Helpoemer")],
)
stat_pre = dict(
    id=101403041, artId=101403041, name="Teardrop the Rikka Empress",
    frameType="xyz", attribute="WATER", race="Plant", level=10, atk=3200, **{"def": 3200},
    isUnreleased=True,
)
stat_entry = dict(
    id=94078362, name="Teardrop the Rikka Sacred Queen", type="XYZ Monster",
    attribute="WATER", race="Plant", level=10, atk=3200, **{"def": 3200},
)
matched_cnt, alias_map = updater.sync_ygopro_passcodes(
    [renamed_pre, stat_pre],
    [renamed_entry, stat_entry],
)
assert matched_cnt == 2
assert renamed_pre["importCode"] == 82951145 and renamed_pre["altName"] == "Helpoemer, Chanter of the Sun God"
assert stat_pre["importCode"] == 94078362 and stat_pre["altName"] == "Teardrop the Rikka Sacred Queen"
assert alias_map["82951145"] == 101403001 and alias_map["94078362"] == 101403041

# Distinct 'always treated as' cards must not be dropped by _is_alt_art_alias
sample_datas = {1295111: (1295111,), 101403062: (101403062,), 1295112: (1295112,)}
sample_texts = {
    1295111: (1295111, "Salamangreat Sanctuary", ""),
    101403062: (101403062, "Salamangreat Shrine", ""),
    1295112: (1295112, "Salamangreat Sanctuary", ""),
}
assert not updater._is_alt_art_alias("Salamangreat Shrine", 1295111, sample_datas, sample_texts)
assert updater._is_alt_art_alias("Salamangreat Sanctuary", 1295111, sample_datas, sample_texts)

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
