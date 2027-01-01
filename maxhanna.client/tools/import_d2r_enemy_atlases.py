"""Rebuild the D2 survivors enemy atlases from the D2R extraction.

Every animation in `d2r extract/data/global/monsters` keeps its
original name (`<code><variant><difficulty><sequence><weapon>.dcc`), so the
correct art for a monster is selected by its `monstats.txt` code instead of
guessing which unnamed `File########.xxx` dump belongs to it.

This replaces the old importers that drove `dcc-convert.exe` over the mod
overlay in `Desktop/d2/Data`, which is why the Blunderbore used to be drawn with
a Diablo 1 goatman sheet: `Y#` is not the Blunderbore, `PN` is.

Each sheet keeps the exact geometry it already has - the importer reads the
existing atlas to derive its cell size - so the runtime crops, the layout table
and every frame-index constant stay valid:

* walk frames fill the direction rows of the movement block,
* attack frames fill the same direction rows of the attack block,
* frames are anchored on the DCC direction box, which removes the jitter of the
  hand-assembled sheets.

Usage:
    python tools/import_d2r_enemy_atlases.py [--only blunderbore golem] [--list]
    python tools/import_d2r_enemy_atlases.py --mage
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

import d2r_dc6 as dc6
import d2r_dcc as dcc

PROJECT_ROOT = Path(__file__).resolve().parents[1]
ASSET_ROOT = PROJECT_ROOT / "src" / "assets" / "d2survivors" / "enemies" / "animated"
DEFAULT_SOURCE = Path.home() / "Desktop" / "d2" / "d2r extract" / "data"

#: A sheet is a grid of small sprites on a mostly empty canvas: about a tenth of
#: it is drawn.  The art is soft-shaded, so a 256-colour palette keeps it to the
#: eye and cuts the file to a quarter of its size.  The four-band sheets had
#: grown the download four times over, so every sheet is written this way.
SHEET_COLOURS = 256


def save_sheet(sheet: Image.Image, destination: Path) -> None:
    """Write a sheet as a palette PNG, or plain when the palette is no smaller."""
    plain = destination.with_name(destination.name + ".plain")
    sheet.save(plain, format="PNG", optimize=True)
    palette = sheet.convert("RGBA").quantize(colors=SHEET_COLOURS, method=Image.FASTOCTREE)
    scratch = destination.with_name(destination.name + ".palette")
    palette.save(scratch, format="PNG", optimize=True)
    keep, drop = ((scratch, plain) if scratch.stat().st_size < plain.stat().st_size
                  else (plain, scratch))
    keep.replace(destination)
    drop.unlink()

# species -> (monster code, output file, columns, rows)
#
# Only species drawn from an eight-direction atlas are listed: the ones still
# served by a flat single-cell rip already show real Diablo II art.
SPECIES: dict[str, tuple[str, str, int, int]] = {
    "fallen": ("FA", "fallen.png", 13, 1),
    "goatman": ("GM", "goatman-walk.png", 14, 16),
    "skeleton": ("SK", "skeleton.png", 16, 1),
    "skeletonWarrior": ("SK", "skeleton-warrior.png", 16, 16),
    "golem": ("G1", "golem.png", 16, 16),
    "sandRaider": ("SR", "raider.png", 21, 16),
    "sandMaggot": ("SM", "maggot.png", 18, 32),
    "sandMaggotYoung": ("SB", "sand-maggot-young.png", 18, 16),
    "sandMaggotQueen": ("MQ", "maggot-queen.png", 18, 16),
    "scarab": ("SC", "scarab.png", 16, 16),
    # spiderDemon is a NEW_SPECIES atlas; its old 18-column entry here would
    # corrupt the sheet if a plain (non---new) rebuild were run.
    "spikeFiend": ("SI", "spike-fiend.png", 16, 16),
    "leaper": ("SL", "leaper.png", 20, 16),
    "blunderbore": ("PN", "blunderbore.png", 16, 16),
    "mauler": ("PN", "mauler.png", 16, 16),
    "fetish": ("FE", "fetish.png", 13, 24),
    "boneFetish": ("FK", "bone-fetish.png", 13, 24),
    "council": ("HP", "council.png", 20, 24),
    "nihlathak": ("XU", "nihlathak.png", 14, 16),
    "painWorm": ("46", "pain-worm.png", 9, 16),
    "regurgitator": ("45", "regurgitator.png", 16, 16),
    "salamander": ("SD", "salamander.png", 16, 16),
    "siegeBeast": ("OX", "siege-beast.png", 18, 16),
    "deathMauler": ("M5", "death-mauler.png", 12, 8),
    "wendigo": ("YE", "wendigo.png", 12, 8),
    "andariel": ("AN", "andariel.png", 12, 8),
    "duriel": ("DU", "duriel.png", 16, 16),
    "mephisto": ("MP", "mephisto.png", 18, 24),
    "diablo": ("DI", "diablo.png", 14, 8),
    "baalsMinion": ("43", "baals-minion.png", 16, 24),
    "baal": ("42", "baal.png", 14, 24),
}

# Species whose art was still a flat single-cell rip or a sheet borrowed from
# another monster. They get a brand new atlas instead of a rebuild, so the cell
# size and the frame count are chosen here and mirrored in
# ENEMY_SPRITE_LAYOUTS / ENEMY_SPRITE_CELLS in d2survivors.component.ts.
#
# species -> (monster code, output file, columns, cell width, cell height)
# Atlases rebuilt by the builders below carry walk and attack only. The runtime
# also plays a neutral idle clip from a third block of eight rows appended by
# tools/add_enemy_idle_blocks.py, so re-run that tool after rebuilding any sheet
# it lists; the builders cannot produce that block themselves.
NEW_SPECIES: dict[str, tuple[str, str, int, int, int]] = {
    "balrog": ("DM", "balrog.png", 16, 224, 152),
    "bloodLord": ("L3", "blood-lord.png", 16, 64, 64),
    # SP has twelve walk cels and eleven attack cels per facing. Keep the twelve
    # columns explicit; the old eighteen-column entry was stale and would slice
    # the regenerated sheet at the wrong cell width.
    "spiderDemon": ("SP", "spider-demon.png", 12, 160, 128),
    "fetishShaman": ("FS", "fetish-shaman.png", 17, 112, 96),
    # The Act V minotaur is the Blood Lord composite (L3), including its axes.
    # TH is a Thorned Hulk and was producing a completely different creature.
    "minotaur": ("L3", "minotaur.png", 16, 128, 128),
    # Act 4 flesh beasts: the flat 49x50 and 42x48 rips lost their animation,
    # while VC and VM both have eight-direction walk and attack DCCs.
    "vileChild": ("VC", "vile-child.png", 10, 120, 80),
    "vileMother": ("VM", "vile-mother.png", 17, 152, 112),
    # Radament's own `radament` monster (RD), not the mummy family it is
    # spawned from: RD has eight-direction neutral, walk, attack and death
    # DCCs.  Eighteen columns keep his full eighteen-cel walk, and the
    # sixteen-cel attack repeats its last pose into the spare columns.
    "radament": ("RD", "radament.png", 18, 128, 128),
    # The Den of Evil's zombie (ZM): eight-direction neutral, walk, bite and
    # death COFs. Twelve walk cels and sixteen bite cels per facing, so sixteen
    # columns hold the bite whole and repeat the shorter walk. Its sheet is
    # built with four bands of eight facing rows: the neutral (idle) clip,
    # the walk, the bite and the death.
    "zombie": ("ZM", "zombie.png", 16, 112, 112),
    # The Warlock's Tainted: the bighead demon family (BH), which monstats names
    # "Tainted". It used to be drawn with the Blood Lord's sheet (L3), a
    # different, larger demon.
    "tainted": ("BH", "tainted.png", 16, 96, 96),
}

# Act I families that used to be drawn with a stand-in from another act (a
# Quill Rat with the Spike Fiend, a Corrupt Rogue with the Sand Raider). Each
# family gets its own two-band atlas: eight directional walk rows above eight
# directional attack rows, flattened from its own COFs so every layer - weapon,
# shield, cloak - comes with it.
#
# species -> (code, output file, columns, cell width, cell height,
#             (walk COF, attack COF or None))
ACT1_SPECIES: dict[str, tuple[str, str, int, int, int, tuple[str, str | None]]] = {
    # Quill Rat, Gargantuan Beast, Corrupt Rogue, Skeleton Archer, Vampire,
    # Devilkin and Fallen Shaman are not listed here: they carry a fourth band
    # and are built by --four-band (see FOUR_BAND_SPECIES below). Building them
    # here would write a sixteen-row sheet over the thirty-two-row one the
    # runtime expects.
    # The spider family (SP) carries four bands and is built by --four-band
    # (see FOUR_BAND_SPECIES below).
}

# Families rebuilt with four bands of eight facing rows: the neutral (idle)
# clip, the walk, the attack and the death. The runtime plays the idle band while
# the monster stands, the walk while it moves, the attack while it strikes and
# the death band on the corpse, so rows 0-7 are the neutral clip, 8-15 the walk,
# 16-23 the attack and 24-31 the death.
#
# species -> (code, output file, columns, cell width, cell height,
#             (idle COF, walk COF, attack COF, death COF))
FOUR_BAND_SPECIES: dict[str, tuple[str, str, int, int, int, tuple[str, str, str, str]]] = {
    # The spider family is SP (Arach, Sand Fisher, Poison Spinner, Flame Spider,
    # Spider Magus). It has neutral, walk, attack, and a seventeen-cel death;
    # the one-cel dead pose fills the eighteenth column after the fall.
    "arachnid": ("SP", "arachnid.png", 18, 160, 128,
                 ("spnuhth.cof", "spwlhth.cof", "spa1hth.cof", "spdthth.cof")),
    # The Bone Warrior carries the complete SK 1hs set: neutral, walk, attack
    # and the 19-cel fall. A twentieth column holds the one-cel dead pose so
    # the corpse settles fully after the fall.
    "boneWarrior": ("SK", "bone-warrior.png", 20, 123, 105,
                    ("sknu1hs.cof", "skwl1hs.cof", "ska11hs.cof", "skdt1hs.cof")),
    "fallen": ("FA", "fallen.png", 13, 91, 75,
               ("fanuhth.cof", "fawlhth.cof", "faa1hth.cof", "fadthth.cof")),
    "devilkin": ("FA", "devilkin.png", 13, 91, 75,
                 ("fanuhth.cof", "fawlhth.cof", "faa1hth.cof", "fadthth.cof")),
    # The rogue's death runs twenty-four cels a facing: the body falls and
    # then her spirit pulls free and rises away. The dead clip's one corpse cel
    # follows as the twenty-fifth column, after the spirit has gone.
    "corruptRogue": ("CR", "corrupt-rogue.png", 25, 114, 180,
                     ("crnu1hs.cof", "crwl1hs.cof", "cra11hs.cof", "crdt1hs.cof")),
    "skeletonArcher": ("SK", "skeleton-archer.png", 16, 123, 105,
                       ("sknubow.cof", "skwlbow.cof", "ska1bow.cof", "skdtbow.cof")),
    "quillRat": ("SI", "quill-rat.png", 16, 96, 80,
                 ("sinuhth.cof", "siwlhth.cof", "sia1hth.cof", "sidthth.cof")),
    # The beast's fall runs eighteen cels a facing, so the sheet is eighteen
    # columns wide. Twelve columns cut the last six off and the body stopped
    # half way down. Its walk and attack run twelve, and repeat into the spare
    # columns; the runtime reads their own frame counts.
    "gargantuanBeast": ("YE", "gargantuan-beast.png", 18, 161, 100,
                        ("yenuhth.cof", "yewlhth.cof", "yea1hth.cof", "yedthth.cof")),
    # The shaman was imported with walk and attack alone, in sixteen rows, so a
    # felled one had no death at all. FS carries all four clips: its fall runs
    # twenty-one cels a facing, so the sheet is twenty-one columns wide.
    "fallenShaman": ("FS", "fallen-shaman.png", 21, 112, 96,
                     ("fsnuhth.cof", "fswlhth.cof", "fsa1hth.cof", "fsdthth.cof")),
    "vampire": ("VA", "vampire.png", 16, 128, 128,
                ("vanuhth.cof", "vawlhth.cof", "vaa1hth.cof", "vadthth.cof")),
    # The Wraith shimmers in place and the Dark Stalker draws and looses her bow:
    # both were imported with walk and attack alone, so standing still held one
    # walk cel and a spent archer had no death at all. CR's clips are the bow
    # variants, the same ones its walk and attack bands were cut from.
    "wraith": ("WR", "wraith.png", 16, 128, 128,
               ("wrnuhth.cof", "wrwlhth.cof", "wra1hth.cof", "wrdthth.cof")),
    # The bow variant's death also runs twenty-four cels, with the spirit
    # leaving the body, so it carries the same twenty-five-column sheet with
    # the dead clip's corpse cel in the last column.
    "darkStalker": ("CR", "dark-stalker.png", 25, 114, 180,
                    ("crnubow.cof", "crwlbow.cof", "cra1bow.cof", "crdtbow.cof")),
    # The Hell Bovine is EC in monstats (CO is only the Act V "cow" prop and
    # has no strike). EC carries all four clips, and `eca1hth` runs nineteen
    # cels a facing, so the sheet is nineteen columns wide to hold the whole
    # swing. It was imported with walk and attack alone, so a standing cow
    # held one walk cel and a felled one had no death at all.
    "hellBovine": ("EC", "hell-bovine.png", 19, 180, 180,
                   ("ecnuhth.cof", "ecwlhth.cof", "eca1hth.cof", "ecdthth.cof")),
    # The Act III families: the thorned hulks (TH, and the Thrasher is another
    # TH hulk on the same sheet), the fetish blowpipes (FC), the bog creatures
    # (FD), the giant mosquitoes (MO), the soul killers (FE), the tree lurkers
    # (SL) and the swarmers (SW). Each carries neutral, walk, attack and death
    # COFs, so a standing one breathes and a felled one falls.
    # The hulk's death runs 23 cels: with sixteen columns the last seven were
    # cut off and the body stopped half sunk. The living clips repeat into the
    # spare columns; the runtime only reads their own frame counts for them.
    "thornHulk": ("TH", "thorn-hulk.png", 23, 170, 180,
                  ("thnuhth.cof", "thwlhth.cof", "tha1hth.cof", "thdthth.cof")),
    "thrasher": ("TH", "thorn-hulk.png", 23, 170, 180,
                 ("thnuhth.cof", "thwlhth.cof", "tha1hth.cof", "thdthth.cof")),
    # The blowpipe's cels are the smallest in the game: the standing fetish is
    # 24x38 pixels, and at 112x96 the runtime stretched it to its drawn height
    # and it read as blocks. The cell is wide because the fallen fetish lies
    # 136 pixels across, and the whole sheet shares one scale.
    "fetishBlowpipe": ("FC", "fetish-blowpipe.png", 16, 320, 140,
                       ("fcnuhth.cof", "fcwlhth.cof", "fca1hth.cof", "fcdthth.cof")),
    "bogCreature": ("FD", "bog-creature.png", 16, 128, 112,
                    ("fdnuhth.cof", "fdwlhth.cof", "fda1hth.cof", "fddthth.cof")),
    "giantMosquito": ("MO", "giant-mosquito.png", 16, 128, 96,
                      ("monuhth.cof", "mowlhth.cof", "moa1hth.cof", "modthth.cof")),
    "soulKiller": ("FE", "soul-killer.png", 16, 91, 101,
                   ("fenuhth.cof", "fewlhth.cof", "fea1hth.cof", "fedthth.cof")),
    "treeLurker": ("SL", "tree-lurker.png", 16, 120, 120,
                   ("slnuhth.cof", "slwlhth.cof", "sla1hth.cof", "sldthth.cof")),
    "swarmer": ("SW", "swarmer.png", 16, 128, 96,
                ("swnuhth.cof", "swwlhth.cof", "swa1hth.cof", "swdthth.cof")),
    # The Act II Hell Clan is a two-handed goatman (GM): neutral, walk, the
    # 20-cel overhead swing and the 19-cel fall. Twenty columns hold the whole
    # swing; the dead pose fills the last column after the fall.
    "hellClan": ("GM", "hell-clan.png", 20, 160, 160,
                 ("gmnu2hs.cof", "gmwl2hs.cof", "gma12hs.cof", "gmdthth.cof")),
    # The Act II/Act V Invader and Assailant share SR's 15-cel neutral, 29-cel
    # run, 15-cel attack and 18-cel fall. The dead pose fills the spare column.
    "invader": ("SR", "invader.png", 29, 200, 192,
                ("srnuhth.cof", "srwlhth.cof", "sra1hth.cof", "srdthth.cof")),
    # The mummy family (mummy, greater mummy, preserved dead) shares MM's sheet.
    # MM carries a real 18-cel fall, so the sheet is eighteen columns wide and
    # its four bands hold the neutral, walk, attack and death clips.
    "mummy": ("MM", "mummy.png", 18, 128, 128,
              ("mmnuhth.cof", "mmwlhth.cof", "mma1hth.cof", "mmdthth.cof")),
    # The Dung Soldier is scarab1 (SC) but keeps its own sheet so it gets the
    # real neutral pose and the full twenty-cel death fall instead of sharing
    # the Steel Scarab's two-band sheet.
    "dungSoldier": ("SC", "dung-soldier.png", 20, 224, 224,
                    ("scnuhth.cof", "scwlhth.cof", "sca1hth.cof", "scdthth.cof")),
}

# Dying clips that end with a spirit still in the air. The game switches to
# the one-cel dead clip after the dying clip, so store that corpse cel as the
# final sheet column; the runtime then holds the body without the spirit.
FOUR_BAND_DEAD_COF = {
    "arachnid": "spddhth.cof",
    "boneWarrior": "skdd1hs.cof",
    "corruptRogue": "crdd1hs.cof",
    "darkStalker": "crddbow.cof",
    "hellClan": "gmddhth.cof",
    "invader": "srddhth.cof",
}

# Act II families, in the same two-band shape as Act I: eight walk rows over
# eight attack rows. Families the extraction draws with the same code share one
# sheet (the Panther Women are all PW, a mummy and a preserved dead are both MM,
# a specter and an apparition both WR, a ghoul lord uses the vampire VA).
ACT2_SPECIES: dict[str, tuple[str, str, int, int, int, tuple[str, str | None]]] = {
    # The mummy family is not listed here: it carries a death band and is built
    # by --four-band (see FOUR_BAND_SPECIES above).
    # GY is the Unraveler family in the extraction, so this sheet is the greater
    # mummy art both species stand in for; UM is the Act IV knight and is not a
    # mummy at all.
    "greaterMummy": ("GY", "greater-mummy.png", 16, 128, 140, ("gywlhth.cof", "gya1hth.cof")),
    "pantherWoman": ("PW", "panther-woman.png", 16, 128, 160, ("pwwl1ht.cof", "pwa11ht.cof")),
    "vultureDemon": ("VD", "vulture-demon.png", 16, 128, 128, ("vdwlhth.cof", "vda1hth.cof")),
    "duneBeast": ("BB", "dune-beast.png", 16, 128, 120, ("bbwlhth.cof", "bba1hth.cof")),
    "batDemon": ("BT", "bat-demon.png", 16, 128, 120, ("btwlhth.cof", "bta1hth.cof")),
    "locustSwarm": ("SW", "locust-swarm.png", 16, 160, 96, ("swwlhth.cof", "swa1hth.cof")),
    "rockWorm": ("SM", "rock-worm.png", 16, 120, 120, ("smwlhth.cof", "sma1hth.cof")),
    "plagueBearer": ("ZM", "plague-bearer.png", 16, 112, 112, ("zmwlhth.cof", "zma1hth.cof")),
    "clawViper": ("SD", "claw-viper.png", 16, 128, 128, ("sdwlhth.cof", "sda1hth.cof")),
    # The Invader is SR, which carries neutral, walk, attack and death COFs built
    # by --four-band. Its walk runs 29 cels, so the sheet is 29 columns wide.
    "horrorMage": ("SK", "horror-mage.png", 16, 128, 128, ("skwlhth.cof", "ska1hth.cof")),
    # The Act II Hell Clan is a two-handed goatman (GM), with its own neutral,
    # walk, attack and death COFs built by --four-band. Twenty columns hold the
    # whole 20-cel overhead swing and the 19-cel fall plus dead pose.
    "crusher": ("YE", "crusher.png", 12, 161, 100, ("yewlhth.cof", "yea1hth.cof")),
    "gorebelly": ("PN", "gorebelly.png", 16, 85, 117, ("pnwlhth.cof", "pna1hth.cof")),
    "steelScarab": ("SC", "steel-scarab.png", 16, 128, 128, ("scwlhth.cof", "sca1hth.cof")),
}

# Act III families, in the same two-band shape. Families the extraction draws
# with one code share a sheet: Thrasher is another TH thorned hulk, Gloam another
# WW willowisp, Winged Nightmare the VD vulture, Night Lord the VA vampire, and
# Heirophant another ZP Zakarum priest.
ACT3_SPECIES: dict[str, tuple[str, str, int, int, int, tuple[str, str | None]]] = {
    # The thorned hulks, the fetish blowpipes, the bog creatures, the giant
    # mosquitoes, the soul killers, the tree lurkers and the swarmers are not
    # listed here: they carry a fourth band and are built by --four-band (see
    # FOUR_BAND_SPECIES below). Building them here would write a sixteen-row
    # sheet over the thirty-two-row one the runtime expects.
    "cloudStalker": ("BK", "cloud-stalker.png", 16, 128, 112, ("bkwlhth.cof", "bka1hth.cof")),
    "willowisp": ("WW", "willowisp.png", 16, 128, 128, ("wwwlhth.cof", "wwa1hth.cof")),
    "drownedCarcass": ("ZM", "drowned-carcass.png", 16, 112, 112, ("zmwlhth.cof", "zma1hth.cof")),
    "zakarumZealot": ("ZZ", "zakarum-zealot.png", 16, 112, 160, ("zzwlhth.cof", "zza1hth.cof")),
    "zakarumPriest": ("ZP", "zakarum-priest.png", 16, 112, 160, ("zpwlhth.cof", "zpa1hth.cof")),
    # mauler is rebuilt from the flat PN frames like blunderbore so its walk and
    # attack art fills the 85x117 cells; the COF pass drew it at half size.
    "cadaver": ("MM", "cadaver.png", 16, 128, 128, ("mmwlhth.cof", "mma1hth.cof")),
}

# Act IV families, in the same two-band shape. One code's sheet serves the
# variants drawn with it: all three knights are UM, a pit lord and a venom lord
# are both DM megademons, a stygian hag and a grotesque are both VM, and a storm
# caster is another FR strangler.
ACT4_SPECIES: dict[str, tuple[str, str, int, int, int, tuple[str, str | None]]] = {
    "doomKnight": ("UM", "doom-knight.png", 16, 128, 160, ("umwlhth.cof", "uma1hth.cof")),
    "megademon": ("DM", "megademon.png", 16, 224, 152, ("dmwlhth.cof", "dma1hth.cof")),
    "cliffLurker": ("SP", "cliff-lurker.png", 16, 160, 128, ("spwlhth.cof", "spa1hth.cof")),
    "corpseSpitter": ("CS", "corpse-spitter.png", 16, 128, 128, ("cswlhth.cof", "csa1hth.cof")),
    "fleshSpawner": ("VM", "flesh-spawner.png", 16, 152, 112, ("vmwlhth.cof", "vma1hth.cof")),
    "strangler": ("FR", "strangler.png", 16, 128, 140, ("frwlhth.cof", "fra1hth.cof")),
    "damned": ("BH", "damned.png", 16, 96, 96, ("bhwlhth.cof", "bha1hth.cof")),
}

# Act V families, in the same two-band shape. One code's sheet serves the
# variants drawn with it: the minion family (Slayer, Hell Spawn, Ice Boar) is XX,
# the succubi are 0B, the witches 0C, the snow yetis IO and the frozen horrors
# F0.
ACT5_SPECIES: dict[str, tuple[str, str, int, int, int, tuple[str, str | None]]] = {
    "minion": ("xx", "minion.png", 16, 160, 180, ("xxwlhth.cof", "xxa1hth.cof")),
    "imp": ("ip", "imp.png", 16, 96, 96, ("ipwlhth.cof", "ipa1hth.cof")),
    "succubus": ("0b", "succubus.png", 16, 128, 160, ("0bwlhth.cof", "0ba1hth.cof")),
    "vileWitch": ("0c", "vile-witch.png", 16, 112, 160, ("0cwlhth.cof", "0ca1hth.cof")),
    "snowYeti": ("io", "snow-yeti.png", 16, 160, 180, ("iowlhth.cof", "ioa1hth.cof")),
    "frozenHorror": ("f0", "frozen-horror.png", 16, 128, 160, ("f0wlhth.cof", "f0a1hth.cof")),
    "putridDefiler": ("45", "putrid-defiler.png", 16, 128, 128, ("45wlhth.cof", "45a1hth.cof")),
    "reanimated": ("re", "reanimated.png", 16, 112, 112, ("rewlhth.cof", "rea1hth.cof")),
    "bloodBringer": ("ox", "blood-bringer.png", 16, 144, 144, ("oxwlhth.cof", "oxa1hth.cof")),
    "minionOfDestruction": ("43", "minion-of-destruction.png", 16, 160, 160, ("43wlhth.cof", "43a1hth.cof")),
}

# `composit.txt` row order: component 0 is HD, 1 TR, 2 LG, 3 RA, 4 LA,
# 5 RH, 6 LH, 7 SH, and 8..15 are S1..S8. A COF lists which of these layers
# form one animation and the per-frame back-to-front draw order.
COMPOSIT_ROWS = ("hd", "tr", "lg", "ra", "la", "rh", "lh", "sh",
                 "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8")
# Species built from layered COFs instead of the flat `tr` body DCC.
COF_SPECIES = {
    "vileChild", "vileMother", "minotaur", "baalsMinion",
    # Fetish and Bone Fetish keep their weapon in the `rh` layer, and the
    # Council's idle/walk/attack clips have different lengths. Flattening the
    # COFs keeps every part and its original timing.
    "fetish", "boneFetish", "council",
    # A zombie is drawn from several layers, not one body DCC: its `tr` body
    # alone is a headless torso. Flatten the COFs so the head and both arms
    # come with it.
    "zombie",
}

# Some monster families use numbered COF names (`fknu1hs.cof`) or label the
# hand-to-hand clips `hth` while still recording a 1hs weapon layer. Name the
# exact COF used by each rebuilt animation so those files are not guessed.
COF_NAMES: dict[str, dict[str, str]] = {
    "fetish": {"nu": "fenuhth.cof", "wl": "fewlhth.cof", "a1": "fea1hth.cof"},
    "boneFetish": {"nu": "fknu1hs.cof", "wl": "fkwl1hs.cof", "a1": "fka11hs.cof"},
    "council": {"nu": "hpnuhth.cof", "wl": "hpwlhth.cof", "a1": "hpa1hth.cof"},
}

# Variant folders in preference order: the plain "tr" animation is the one the
# game shows for ordinary monsters; the HD folders only hold some monsters.
VARIANT_PREFERENCE = ("tr", "hd", "ra", "rh", "la", "lg", "s1", "s2", "s3")


#: Weapon tokens that end a monster clip's file name, after its two-letter
#: animation code: `rdtrlitdthth.dcc` is RD, `tr` body, `lit` palette, `dt` death
#: and `hth` hands.
WEAPON_TOKENS = ("hth", "1hs", "2hs", "1ht", "2ht", "stf", "bow", "xbw", "spr")


def animation_code(path: Path) -> str | None:
    """The two-letter animation a monster clip holds, from its file name.

    The code sits right before the weapon token: `rdtrlitdthth.dcc` is the death
    (`dt`) clip and `rdtrlitddhth.dcc` the hit (`dd`). A plain `in` test cannot
    tell them apart - Radament's own name starts `rdt`, so `dt` appeared in every
    one of his clips and he played his hit as his death.
    """
    stem = path.stem.lower()
    for weapon in WEAPON_TOKENS:
        if stem.endswith(weapon) and len(stem) > len(weapon) + 2:
            return stem[-len(weapon) - 2:-len(weapon)]
    return stem[-2:]


def find_animation(monster_dir: Path, sequence: str) -> Path | None:
    """Pick the best DCC for `sequence` ("wl" or "a1") for a monster code."""
    exact: list[tuple[int, str, Path]] = []
    for variant_dir in sorted(p for p in monster_dir.iterdir() if p.is_dir()):
        rank = (VARIANT_PREFERENCE.index(variant_dir.name)
                if variant_dir.name in VARIANT_PREFERENCE else len(VARIANT_PREFERENCE))
        for path in sorted(variant_dir.glob("*.dcc")):
            # Match the real animation code strictly: a substring test would
            # match `wl` inside the `pwl...` file prefix.
            if animation_code(path) != sequence:
                continue
            name = path.name.lower()
            # Neutral hand-to-hand animations read best for a survivor monster.
            bonus = 0 if "hth" in name else 1
            exact.append((rank * 10 + bonus, path.name, path))
    return sorted(exact)[0][2] if exact else None


def frame_crop(animation: dict, direction_index: int, frame_index: int) -> Image.Image:
    """One frame from a direction canvas, anchored where the DCC puts it."""
    direction = animation["dirs"][direction_index]
    xmin, ymin, _, _ = direction["box"]
    frame = direction["frames"][frame_index]
    canvas = Image.new("RGBA", (direction["box"][2], direction["box"][3]), (0, 0, 0, 0))
    bitmap = direction["bitmaps"][frame_index]
    canvas.alpha_composite(dcc.frame_image(bitmap, frame["width"], frame["height"],
                                           CURRENT_PALETTE),
                           (frame["xmin"] - xmin, frame["ymin"] - ymin))
    # Keep only this frame, but inside the direction canvas so the offsets hold.
    mask = Image.new("L", canvas.size, 0)
    mask.paste(255, (frame["xmin"] - xmin, frame["ymin"] - ymin,
                     frame["xmin"] - xmin + frame["width"], frame["ymin"] - ymin + frame["height"]))
    canvas.putalpha(Image.composite(canvas.getchannel("A"), Image.new("L", canvas.size, 0), mask))
    return canvas


def clear_black_pixels(image: Image.Image) -> Image.Image:
    """Make the opaque near-black pixels of a sheet transparent."""
    result = image.copy()
    pixels = result.load()
    for y in range(result.height):
        for x in range(result.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha and max(red, green, blue) <= 48:
                pixels[x, y] = (0, 0, 0, 0)
    return result


def fade_mosquito_wings(image: Image.Image) -> Image.Image:
    """Make the Giant Mosquito's opaque black wing fill see-through.

    Its DCC paints the wings as a near-black neutral wash with a lighter grey
    centre. Flattening the layers leaves that wash opaque, so most of the sprite
    is a black blob around a small brown body. The wings are meant to be
    translucent: neutral pixels away from the brown body take their alpha from
    their brightness and get a clean pale membrane tint, so dark wing shadows
    fade softly instead of leaving dark chunks. The brown body and legs, and
    the dark pixels right beside them, stay opaque.
    """
    result = image.copy()
    pixels = result.load()
    width, height = result.size
    # The body and legs are warm brown; the wing wash is neutral grey, even
    # where a few wing pixels carry a faint blue or green tint.
    def is_body_colour(red: int, green: int, blue: int) -> bool:
        high = max(red, green, blue)
        spread = high - min(red, green, blue)
        return high >= 20 and spread > 12 and spread >= high * 0.4

    colored = [[False] * width for _ in range(height)]
    for y in range(height):
        for x in range(width):
            red, green, blue, alpha = pixels[x, y]
            if alpha and is_body_colour(red, green, blue):
                colored[y][x] = True
    near_colored = [[False] * width for _ in range(height)]
    for y in range(height):
        for x in range(width):
            if not colored[y][x]:
                continue
            for yy in range(max(0, y - 1), min(height, y + 2)):
                for xx in range(max(0, x - 1), min(width, x + 2)):
                    near_colored[yy][xx] = True
    # Wing brightness measured from the unfaded sheets: 8 is the faintest
    # visible membrane edge and 110 the brightest highlight. Alpha tops out at
    # 0.7 so the map still shows through the wing.
    wing_min = 8
    wing_max = 110
    max_wing_alpha = 0.7
    for y in range(height):
        for x in range(width):
            red, green, blue, alpha = pixels[x, y]
            if not alpha or near_colored[y][x]:
                continue
            if is_body_colour(red, green, blue):
                continue
            high = max(red, green, blue)
            fade = max(0.0, min(1.0, (high - wing_min) / (wing_max - wing_min)))
            fade = fade * fade * (3 - 2 * fade)
            out_alpha = round(alpha * fade * max_wing_alpha)
            if out_alpha <= 0:
                pixels[x, y] = (0, 0, 0, 0)
            else:
                # Give the membrane a clean pale tint instead of keeping the
                # original near-black wash. Dark wing shadows then fade to a
                # soft edge instead of showing as dark chunks near the tips.
                lift = min(255, 150 + round(high * 0.65))
                pixels[x, y] = (lift - 3, lift + 1, lift + 5, out_alpha)
    return result


def fade_pain_worm_matte(image: Image.Image) -> Image.Image:
    """Replace the Pain Worm's baked black silhouette with soft alpha.

    Its DCC paints an opaque black, body-shaped backdrop enclosed by transparent
    pixels, so the renderer's border clean-up never reaches it. Deriving alpha
    from luminance removes that silhouette while keeping the blue body and glow.
    """
    result = image.copy()
    pixels = result.load()
    for y in range(result.height):
        for x in range(result.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha == 0:
                continue
            high = max(red, green, blue)
            fade = max(0.0, min(1.0, (high - 20) / 75))
            fade = fade * fade * (3 - 2 * fade)
            out_alpha = min(255, round(alpha * fade * 1.15))
            if out_alpha == 0:
                pixels[x, y] = (0, 0, 0, 0)
            else:
                pixels[x, y] = (
                    min(255, round(red * 1.15 + 12)),
                    min(255, round(green * 1.15 + 12)),
                    min(255, round(blue * 1.15 + 12)),
                    out_alpha,
                )
    return result


def parse_cof(path: Path) -> dict:
    """Read a COF's layer records, frame count and per-frame draw order."""
    data = path.read_bytes()
    if len(data) < 28:
        raise ValueError(f"{path.name} is too short for a COF")
    layers, frames, directions = data[0], data[1], data[2]
    if not layers or not frames or not directions:
        raise ValueError(f"{path.name} has no layers, frames or directions")
    records = []
    for index in range(layers):
        start = 28 + index * 9
        records.append((data[start], data[start + 5:start + 8].decode("ascii", "replace")))
    order_length = directions * frames * layers
    if len(data) < 28 + 9 * layers + frames + order_length:
        raise ValueError(f"{path.name} is truncated")
    order_start = len(data) - order_length
    return {
        "layers": records,
        "frames": frames,
        "directions": directions,
        "order": list(data[order_start:]),
    }


def find_layer_dcc(monster_dir: Path, code: str, layer: str, mode: str, wclass: str,
                   element: str | None = None) -> Path | None:
    """Find the DCC for one COF component, preferring its lit variant."""
    layer_dir = monster_dir / layer
    if not layer_dir.is_dir():
        return None
    prefix = f"{code.lower()}{layer.lower()}"
    suffix = f"{wclass.lower()}.dcc"
    exact: list[tuple[int, str, Path]] = []
    for path in layer_dir.glob("*.dcc"):
        name = path.name.lower()
        if not name.startswith(prefix) or not name.endswith(suffix):
            continue
        # s4/s5 hold the skeletal mage's four palette variants. The base
        # skeleton layers are shared by every element, so only those two layers
        # should be filtered by the cold/fire/lightning/poison code.
        if element and layer in {"s4", "s5"} and not name.startswith(prefix + element):
            continue
        # Match the real animation code strictly. A plain substring test matches
        # the `wl` inside the `pwl...` file prefix, so `la` and `lh` walk layers
        # picked their attack DCCs instead of their walk DCCs.
        if animation_code(path) != mode:
            continue
        exact.append((0 if "lit" in name else 1, name, path))
    return sorted(exact)[0][2] if exact else None


def load_cof_animation(monster_dir: Path, code: str, mode: str,
                       cof_name: str | None = None, element: str | None = None) -> dict | None:
    """Load every DCC layer and the frame metadata for one COF animation."""
    cof_path = monster_dir / "cof" / (cof_name or f"{code.lower()}{mode}hth.cof")
    if not cof_path.is_file():
        return None
    try:
        cof = parse_cof(cof_path)
    except ValueError:
        return None
    layers = {}
    for component, wclass in cof["layers"]:
        if not 0 <= component < len(COMPOSIT_ROWS):
            return None
        path = find_layer_dcc(monster_dir, code, COMPOSIT_ROWS[component], mode, wclass, element)
        if path is None:
            return None
        try:
            layers[component] = dcc.parse(path.read_bytes())
        except dcc.DCCError:
            return None
    if not layers:
        return None
    frames = min([cof["frames"]] + [animation["frames_per_dir"] for animation in layers.values()])
    directions = min([cof["directions"]] + [animation["directions"] for animation in layers.values()])
    return {"cof": cof, "layers": layers, "frames": frames, "directions": directions}


def key_additive_glow(image: Image.Image) -> Image.Image:
    """Key an additively drawn DCC glow's black backdrop to alpha.

    The mage's S4/S5 cels are bright spell energy painted on solid black because
    Diablo II blends them additively over the body. Flattening them as-is leaves
    opaque black rings around the hands, so luminance becomes the opacity.
    """
    result = image.copy()
    pixels = result.load()
    for y in range(result.height):
        for x in range(result.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha == 0:
                continue
            high = max(red, green, blue)
            if high <= 10:
                pixels[x, y] = (0, 0, 0, 0)
                continue
            # The layer was painted on black for additive blending. Convert its
            # brightness to alpha and normalize the colour, so a dark glow pixel
            # becomes a soft bright glow instead of a grey halo over the scene.
            out_alpha = round(alpha * high / 255)
            if out_alpha <= 0:
                pixels[x, y] = (0, 0, 0, 0)
            else:
                gain = 255 / high
                pixels[x, y] = (
                    min(255, round(red * gain)),
                    min(255, round(green * gain)),
                    min(255, round(blue * gain)),
                    out_alpha,
                )
    return result


def composite_frame(animation: dict, direction_index: int, frame_index: int,
                    with_box: bool = False,
                    additive_components: frozenset[int] | None = None):
    """Flatten one COF frame's layers in its recorded back-to-front order."""
    cof = animation["cof"]
    layers = animation["layers"]
    frame_index = min(frame_index, animation["frames"] - 1)
    layer_count = len(cof["layers"])
    order_start = (direction_index * cof["frames"] + frame_index) * layer_count
    order = cof["order"][order_start:order_start + layer_count]
    boxes = []
    for component in order:
        layer = layers.get(component)
        if layer is not None and direction_index < layer["directions"]:
            boxes.append(layer["dirs"][direction_index]["box"])
    if not boxes:
        empty = Image.new("RGBA", (1, 1), (0, 0, 0, 0))
        return (empty, (0, 0, 1, 1)) if with_box else empty
    xmin = min(box[0] for box in boxes)
    ymin = min(box[1] for box in boxes)
    xmax = max(box[0] + box[2] for box in boxes)
    ymax = max(box[1] + box[3] for box in boxes)
    canvas = Image.new("RGBA", (xmax - xmin, ymax - ymin), (0, 0, 0, 0))
    for component in order:
        layer = layers.get(component)
        if layer is None or direction_index >= layer["directions"]:
            continue
        box = layer["dirs"][direction_index]["box"]
        cel = frame_crop(layer, direction_index, min(frame_index, layer["frames_per_dir"] - 1))
        if additive_components and component in additive_components:
            cel = key_additive_glow(cel)
        canvas.alpha_composite(cel, (box[0] - xmin, box[1] - ymin))
    return (canvas, (xmin, ymin, xmax - xmin, ymax - ymin)) if with_box else canvas


def load_units_palette(path: Path) -> list[tuple[int, int, int]]:
    """Read the D2 units palette as RGB; the file stores BGR triples."""
    return [(red, green, blue) for blue, green, red in dcc.load_palette(path)]


CURRENT_PALETTE: list[tuple[int, int, int]] = []

# `units/pal.dat` stores its triples as BGR, but the historical importer read
# them straight into (red, green, blue). Every other sheet was generated that
# way and is tuned around it, so only the species below are rebuilt with the
# channels corrected. The swap turned Andariel's warm red-and-gold palette into
# blue; it did the same to the Fetish's brown skin, the Bone Fetish's leather
# straps, the Council's red robes, the Salamander's red hide and the pale young
# of the Sand Maggot.
BGR_FIXED_SPECIES = {"andariel", "duriel", "fetish", "boneFetish", "council", "mephisto", "radament",
                     "salamander", "sandMaggotYoung", "zombie"}


def fit_into(canvas: Image.Image, width: int, height: int) -> Image.Image:
    scale = min(width / canvas.width, height / canvas.height)
    target = (max(1, round(canvas.width * scale)), max(1, round(canvas.height * scale)))
    resample = Image.LANCZOS if scale < 1 else Image.NEAREST
    return canvas.resize(target, resample)


def build_species(source: Path, species: str) -> str:
    code, out_name, columns, rows = SPECIES[species]
    destination = ASSET_ROOT / out_name
    if not destination.exists():
        return f"skip {species}: {out_name} is missing"
    with Image.open(destination) as existing:
        sheet_width, sheet_height = existing.size
    cell_width, cell_height = sheet_width // columns, sheet_height // rows

    monster_dir = source / "global" / "monsters" / code
    if not monster_dir.is_dir():
        return f"skip {species}: no monsters/{code}"
    walk_path = find_animation(monster_dir, "wl")
    attack_path = find_animation(monster_dir, "a1")
    if walk_path is None:
        return f"skip {species}: {code} has no walk animation"

    walk = dcc.parse(walk_path.read_bytes())
    attack = dcc.parse(attack_path.read_bytes()) if attack_path else None

    directions = min(8, walk["directions"])
    sheet = Image.new("RGBA", (sheet_width, sheet_height), (0, 0, 0, 0))
    # Row blocks, matching enemySpriteDirectionRow():
    #   1 block  (8 rows):  walk only
    #   2 blocks (16 rows): block 0 idle/walk, block 1 attack
    #   3 blocks (24 rows): block 0 idle, block 1 walk, block 2 attack
    blocks = max(1, rows // 8)
    walk_block = 1 if blocks >= 3 else 0
    attack_block = walk_block + 1 if blocks >= 2 else 0

    def paste(image: Image.Image, column: int, row: int) -> None:
        scaled = fit_into(image, cell_width, cell_height)
        if species == "painWorm":
            scaled = fade_pain_worm_matte(scaled)
        left = column * cell_width + (cell_width - scaled.width) // 2
        top = row * cell_height + (cell_height - scaled.height) // 2
        sheet.alpha_composite(scaled, (left, top))

    walk_frames = min(walk["frames_per_dir"], columns)
    for direction in range(directions):
        row = walk_block * 8 + direction
        for frame in range(columns):
            # Every column is filled. The Siege Beast's OX walk clip has only
            # eight real cels while the atlas reserves eighteen; leaving the
            # rest transparent made the monster vanish for most of its walk.
            paste(frame_crop(walk, direction, frame % walk_frames), frame, row)
        if blocks >= 3:
            # Idle block: the renderer reads rows 0-7 while standing still, so a
            # three-block sheet needs the neutral pose there as well.
            paste(frame_crop(walk, direction, 0), 0, direction)

    if attack is not None and rows >= 16:
        attack_frames = min(attack["frames_per_dir"], columns)
        for direction in range(min(directions, attack["directions"])):
            row = attack_block * 8 + direction
            for frame in range(columns):
                # Same guard for short attack clips: OX has nine strike cels,
                # so the unused atlas columns repeat the real animation.
                paste(frame_crop(attack, direction, frame % attack_frames), frame, row)

    expected = (sheet_width, sheet_height)
    save_sheet(sheet, destination)
    with Image.open(destination) as written:
        check = written.size
    assert check == expected, f"{out_name} changed size {expected} -> {check}"
    return (f"{species:16s} {code:3s} {out_name:24s} {check[0]}x{check[1]} cell {cell_width}x{cell_height} "
            f"walk {walk_path.parent.name}/{walk_path.name} ({walk['frames_per_dir']}f)"
            + (f" attack {attack_path.parent.name}/{attack_path.name} ({attack['frames_per_dir']}f)"
               if attack_path else " attack none"))


def build_new_species(source: Path, species: str) -> str:
    """Create a sixteen-row atlas: eight walk rows above eight attack rows."""
    code, out_name, columns, cell_width, cell_height = NEW_SPECIES[species]
    monster_dir = source / "global" / "monsters" / code
    walk_path = find_animation(monster_dir, "wl") if monster_dir.is_dir() else None
    if walk_path is None:
        return f"skip {species}: no walk animation for {code}"
    attack_path = find_animation(monster_dir, "a1")
    walk = dcc.parse(walk_path.read_bytes())
    attack = dcc.parse(attack_path.read_bytes()) if attack_path else None

    sheet = Image.new("RGBA", (columns * cell_width, 16 * cell_height), (0, 0, 0, 0))

    def paste(image: Image.Image, column: int, row: int) -> None:
        scaled = fit_into(image, cell_width, cell_height)
        left = column * cell_width + (cell_width - scaled.width) // 2
        top = row * cell_height + (cell_height - scaled.height) // 2
        sheet.alpha_composite(scaled, (left, top))

    directions = min(8, walk["directions"])
    walk_frames = min(walk["frames_per_dir"], columns)
    for direction in range(directions):
        for frame in range(columns):
            # Every atlas column must hold art. The old loop stopped at the real
            # frame count, leaving the remaining columns transparent; the runtime
            # advanced into them and the monster vanished mid-walk.
            paste(frame_crop(walk, direction, frame % walk_frames), frame, direction)
    attack_frames = 0
    if attack is not None:
        attack_frames = min(attack["frames_per_dir"], columns)
        for direction in range(min(directions, attack["directions"])):
            for frame in range(columns):
                paste(frame_crop(attack, direction, frame % attack_frames), frame, 8 + direction)

    destination = ASSET_ROOT / out_name
    save_sheet(sheet, destination)
    return (f"{species:16s} {code:3s} {out_name:24s} {sheet.width}x{sheet.height} "
            f"cell {cell_width}x{cell_height} walk {walk_frames}f attack {attack_frames}f")


SAND_MAGGOT_YOUNG_BORDER = 2


def build_sand_maggot_young(source: Path) -> str:
    """Rebuild the Sand Maggot Young from SB's real crawl and bite DCCs.

    The old sheet had no walk clip and reused the spit animation as a crawl, so
    the young glided without a locomotion cycle. SB's walk DCC has the real
    eight-frame crawl. Its cels also need one D2R-space origin per facing: the
    generic per-frame centring moves the body up and down by several pixels and
    makes a crawling monster look like it is hovering.
    """
    code, out_name, columns, rows = SPECIES["sandMaggotYoung"]
    destination = ASSET_ROOT / out_name
    if not destination.is_file():
        return f"skip sandMaggotYoung: {out_name} is missing"
    with Image.open(destination) as existing:
        sheet_width, sheet_height = existing.size
    cell_width, cell_height = sheet_width // columns, sheet_height // rows

    monster_dir = source / "global" / "monsters" / code
    walk_path = find_animation(monster_dir, "wl")
    attack_path = find_animation(monster_dir, "a1")
    if walk_path is None:
        return f"skip sandMaggotYoung: {code} has no walk animation"
    clips = [("walk", dcc.parse(walk_path.read_bytes()))]
    if attack_path is not None:
        clips.append(("attack", dcc.parse(attack_path.read_bytes())))

    directions = min(8, *(animation["directions"] for _, animation in clips))
    if directions < 8:
        return f"skip sandMaggotYoung: only {directions} directions"

    def frame_box(animation: dict, direction: int, frame: int) -> tuple[int, int, int, int]:
        cel = animation["dirs"][direction]["frames"][frame]
        return (cel["xmin"], cel["ymin"],
                cel["xmin"] + cel["width"], cel["ymin"] + cel["height"])

    # One union box per facing across walk and bite, so switching state cannot
    # move the young inside its cel, and every crawl frame shares the same
    # ground line instead of being centred independently.
    boxes = []
    for direction in range(directions):
        bounds = [frame_box(animation, direction, frame)
                  for _, animation in clips
                  for frame in range(animation["frames_per_dir"])]
        boxes.append((min(box[0] for box in bounds), min(box[1] for box in bounds),
                      max(box[2] for box in bounds), max(box[3] for box in bounds)))
    widest = max(box[2] - box[0] for box in boxes)
    tallest = max(box[3] - box[1] for box in boxes)
    border = SAND_MAGGOT_YOUNG_BORDER
    scale = min((cell_width - border * 2) / widest, (cell_height - border * 2) / tallest)

    sheet = Image.new("RGBA", (sheet_width, sheet_height), (0, 0, 0, 0))
    frame_counts = []
    for clip_index, (_, animation) in enumerate(clips):
        frame_count = min(animation["frames_per_dir"], columns)
        frame_counts.append(frame_count)
        for direction in range(min(directions, animation["directions"])):
            xmin, _, _, ymax = boxes[direction]
            dir_xmin, dir_ymin, dir_width, dir_height = animation["dirs"][direction]["box"]
            draw_x = round((cell_width - (boxes[direction][2] - xmin) * scale) / 2
                           + (dir_xmin - xmin) * scale)
            draw_y = round((cell_height - border) - (ymax - dir_ymin) * scale)
            row = clip_index * 8 + direction
            for column in range(columns):
                image = frame_crop(animation, direction, column % frame_count)
                image = image.resize(
                    (max(1, round(dir_width * scale)), max(1, round(dir_height * scale))),
                    Image.NEAREST if scale >= 1 else Image.LANCZOS,
                )
                if (draw_x < 0 or draw_y < 0
                        or draw_x + image.width > cell_width
                        or draw_y + image.height > cell_height):
                    raise ValueError(f"sandMaggotYoung frame {column} does not fit its cell")
                sheet.alpha_composite(image, (column * cell_width + draw_x, row * cell_height + draw_y))

    expected = (sheet_width, sheet_height)
    save_sheet(sheet, destination)
    with Image.open(destination) as written:
        check = written.size
    assert check == expected, f"{out_name} changed size {expected} -> {check}"
    return (f"{'sandMaggotYoung':16s} {code:3s} {out_name:24s} "
            f"{check[0]}x{check[1]} cell {cell_width}x{cell_height} "
            f"walk {walk_path.name} ({frame_counts[0]}f) "
            f"attack {attack_path.name if attack_path else 'none'} "
            f"({frame_counts[1] if len(frame_counts) > 1 else 0}f) shared origin")


SPIKE_FIEND_CLIPS = (("walk", "sitrlitwlhth.dcc"), ("attack", "sitrlita2hth.dcc"))
SPIKE_FIEND_COLUMNS = 16
SPIKE_FIEND_CELL = (96, 80)
SPIKE_FIEND_BORDER = 2


def build_spike_fiend(source: Path) -> str:
    """Rebuild the Spike Fiend from SI's walk and quill-throw DCCs.

    The old sheet centred every cel in its own cell, so consecutive frames put
    the beast 10-28 pixels sideways and it visibly vibrated.  Walk and the
    ranged ``a2`` volley (thirteen cels) now share one union box, one scale and
    one origin per facing, so the body stays planted while the quills fan out.
    """
    monster_dir = source / "global" / "monsters" / "SI" / "tr"
    clips: list[tuple[str, dict]] = []
    for label, name in SPIKE_FIEND_CLIPS:
        path = monster_dir / name
        if not path.is_file():
            return f"skip spikeFiend: missing {name}"
        clips.append((label, dcc.parse(path.read_bytes())))
    directions = min(8, *(animation["directions"] for _, animation in clips))
    if directions < 8:
        return f"skip spikeFiend: only {directions} directions"

    cell_width, cell_height = SPIKE_FIEND_CELL
    columns = SPIKE_FIEND_COLUMNS
    border = SPIKE_FIEND_BORDER

    def frame_box(animation: dict, direction: int, frame: int) -> tuple[int, int, int, int]:
        cel = animation["dirs"][direction]["frames"][frame]
        return (cel["xmin"], cel["ymin"],
                cel["xmin"] + cel["width"], cel["ymin"] + cel["height"])

    # One union box per facing covers every walk and attack cel, which is what
    # keeps the same scale and origin across the state change.
    boxes = []
    for direction in range(directions):
        bounds = [frame_box(animation, direction, frame)
                  for _, animation in clips
                  for frame in range(animation["frames_per_dir"])]
        boxes.append((min(box[0] for box in bounds), min(box[1] for box in bounds),
                      max(box[2] for box in bounds), max(box[3] for box in bounds)))
    widest = max(box[2] - box[0] for box in boxes)
    tallest = max(box[3] - box[1] for box in boxes)
    scale = min((cell_width - border * 2) / widest, (cell_height - border * 2) / tallest)

    sheet = Image.new("RGBA", (cell_width * columns, cell_height * 16), (0, 0, 0, 0))
    frame_counts = []
    for clip_index, (_, animation) in enumerate(clips):
        frame_count = min(animation["frames_per_dir"], columns)
        frame_counts.append(frame_count)
        for direction in range(min(directions, animation["directions"])):
            xmin, ymin, xmax, ymax = boxes[direction]
            dir_xmin, dir_ymin = animation["dirs"][direction]["box"][:2]
            draw_x = round((cell_width - (xmax - xmin) * scale) / 2
                           + (dir_xmin - xmin) * scale)
            draw_y = round((cell_height - border) + (dir_ymin - ymax) * scale)
            row = clip_index * 8 + direction
            for column in range(columns):
                image = frame_crop(animation, direction, column % frame_count)
                width = max(1, round(image.width * scale))
                height = max(1, round(image.height * scale))
                image = image.resize(
                    (width, height),
                    Image.NEAREST if scale >= 1 else Image.LANCZOS,
                )
                if draw_x < 0 or draw_y < 0 or draw_x + width > cell_width or draw_y + height > cell_height:
                    raise ValueError(f"spikeFiend frame {column} does not fit its cell")
                sheet.alpha_composite(image, (column * cell_width + draw_x, row * cell_height + draw_y))

    destination = ASSET_ROOT / "spike-fiend.png"
    save_sheet(sheet, destination)
    return (f"{'spikeFiend':16s} SI  spike-fiend.png          {sheet.width}x{sheet.height} "
            f"cell {cell_width}x{cell_height} walk {frame_counts[0]}f attack {frame_counts[1]}f "
            f"scale {scale:.2f}")


# Species whose layered sheet carries a neutral (idle) band above the walk and
# the attack bands, rows 0-7 idle, 8-15 walk and 16-23 attack.
IDLE_BLOCK_SPECIES = {"zombie"}
# Species that also carry the game's death clip as a fourth band, rows 24-31.
DEATH_BLOCK_SPECIES = {"zombie"}
COMPOSITE_BORDER = 2


def build_composite_species(source: Path, species: str) -> str:
    """Build a layered atlas from a monster's COF animations.

    The idle, walk and attack bands share one scale and one DCC-space origin per
    facing. Each frame is placed by that origin instead of being centred in its
    cel on its own: a clip whose limbs or weapon change the frame box then stays
    put, so the neutral band can sit beside the walk and the attack without the
    creature hopping or sliding as it changes state.
    """
    code, out_name, columns, cell_width, cell_height = NEW_SPECIES[species]
    monster_dir = source / "global" / "monsters" / code
    walk = load_cof_animation(monster_dir, code, "wl")
    if walk is None:
        return f"skip {species}: no layered walk for {code}"
    idle = load_cof_animation(monster_dir, code, "nu") if species in IDLE_BLOCK_SPECIES else None
    attack = load_cof_animation(monster_dir, code, "a1")
    death = load_cof_animation(monster_dir, code, "dt") if species in DEATH_BLOCK_SPECIES else None

    clips: list[tuple[str, dict, int]] = []
    if idle is not None:
        clips.append(("idle", idle, 0))
    clips.append(("walk", walk, 8 if idle is not None else 0))
    if attack is not None:
        clips.append(("attack", attack, 16 if idle is not None else 8))
    if death is not None:
        clips.append(("death", death, 24 if idle is not None else 16))
    sheet = Image.new("RGBA", (columns * cell_width, 8 * len(clips) * cell_height), (0, 0, 0, 0))

    directions = min(8, *(animation["directions"] for _, animation, _ in clips))
    if directions <= 0:
        return f"skip {species}: {code} has no facings"
    direction_boxes = []
    for direction in range(directions):
        boxes = []
        for _, animation, _ in clips:
            for frame in range(min(animation["frames"], columns)):
                _, box = composite_frame(animation, direction, frame, with_box=True)
                boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
        direction_boxes.append((
            min(box[0] for box in boxes), min(box[1] for box in boxes),
            max(box[2] for box in boxes), max(box[3] for box in boxes),
        ))
    widest = max(box[2] - box[0] for box in direction_boxes)
    tallest = max(box[3] - box[1] for box in direction_boxes)
    scale = min(
        (cell_width - COMPOSITE_BORDER * 2) / widest,
        (cell_height - COMPOSITE_BORDER * 2) / tallest,
    )
    if scale <= 0:
        return f"skip {species}: {code} frames do not fit {cell_width}x{cell_height}"

    for clip_name, animation, row_start in clips:
        frame_count = max(1, min(animation["frames"], columns))
        for direction in range(min(directions, animation["directions"])):
            xmin, ymin, xmax, ymax = direction_boxes[direction]
            offset_x = (cell_width - (xmax - xmin) * scale) / 2 - xmin * scale
            offset_y = (cell_height - COMPOSITE_BORDER) - ymax * scale
            for column in range(columns):
                # Columns past the clip's real length repeat from its first cel,
                # so no atlas cell is ever transparent.
                image, box = composite_frame(animation, direction, column % frame_count, with_box=True)
                width = max(1, round(image.width * scale))
                height = max(1, round(image.height * scale))
                image = image.resize(
                    (width, height),
                    Image.LANCZOS if scale < 1 else Image.NEAREST,
                )
                left = column * cell_width + round(box[0] * scale + offset_x)
                top = (row_start + direction) * cell_height + round(box[1] * scale + offset_y)
                if (left < column * cell_width or top < (row_start + direction) * cell_height
                        or left + width > (column + 1) * cell_width
                        or top + height > (row_start + direction + 1) * cell_height):
                    raise ValueError(f"{species} {clip_name} frame {column} does not fit its cell")
                sheet.alpha_composite(image, (left, top))

    destination = ASSET_ROOT / out_name
    save_sheet(sheet, destination)
    counts = {name: max(1, min(animation["frames"], columns)) for name, animation, _ in clips}
    return (f"{species:16s} {code:3s} {out_name:24s} {sheet.width}x{sheet.height} "
            f"cell {cell_width}x{cell_height} idle {counts.get('idle', 0)}f "
            f"walk {counts['walk']}f attack {counts.get('attack', 0)}f "
            f"death {counts.get('death', 0)}f "
            f"cof {'/'.join(str(len(animation['cof']['layers'])) for _, animation, _ in clips)} layers")


def build_composite_rebuild(source: Path, species: str) -> str:
    """Rebuild an existing multi-block sheet from its layered COF animations.

    The idle, walk and attack clips share one scale and one DCC-space origin per
    facing.  Without that shared origin each frame is centred independently and
    the creature visibly jitters as its weapon or limbs change the frame box.

    Every atlas column is filled.  A short clip repeats from its first cel once
    its real frames are exhausted, so a loop over the atlas width can never land
    on a transparent cel and make the monster disappear; the runtime separately
    loops only the real frame count.
    """
    code, out_name, columns, rows = SPECIES[species]
    destination = ASSET_ROOT / out_name
    if not destination.is_file():
        return f"skip {species}: missing existing {out_name}"
    existing = Image.open(destination).convert("RGBA")
    cells = COMPOSITE_CELLS.get(species)
    if cells:
        cell_width, cell_height = cells
        sheet_size = (columns * cell_width, rows * cell_height)
    else:
        cell_width = existing.width // columns
        cell_height = existing.height // rows
        sheet_size = existing.size

    monster_dir = source / "global" / "monsters" / code
    cof_names = COF_NAMES.get(species, {})
    idle = load_cof_animation(monster_dir, code, "nu", cof_names.get("nu"))
    walk = load_cof_animation(monster_dir, code, "wl", cof_names.get("wl"))
    attack = load_cof_animation(monster_dir, code, "a1", cof_names.get("a1"))
    if walk is None:
        return f"skip {species}: no layered walk for {code}"
    idle_source = idle or walk

    blocks = max(1, rows // 8)
    walk_block = 1 if blocks >= 3 else 0
    attack_block = walk_block + 1 if blocks >= 2 else 0
    clips = [("idle", idle_source, 0 if blocks >= 3 else None)]
    clips.append(("walk", walk, walk_block * 8))
    if attack is not None and rows >= 16:
        clips.append(("attack", attack, attack_block * 8))

    # Union every clip's frame boxes per facing. The idle, walk and attack
    # blocks then share the same origin, so switching state cannot make the
    # sprite hop or slide inside its cel.
    directions = min(8, *(animation["directions"] for _, animation, _ in clips))
    if directions < 8:
        return f"skip {species}: {code} has only {directions} directions"
    direction_boxes = []
    for direction in range(directions):
        boxes = []
        for _, animation, _ in clips:
            for frame in range(min(animation["frames"], columns)):
                _, box = composite_frame(animation, direction, frame, with_box=True)
                boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
        direction_boxes.append((
            min(box[0] for box in boxes), min(box[1] for box in boxes),
            max(box[2] for box in boxes), max(box[3] for box in boxes),
        ))

    border = 2
    widest = max(box[2] - box[0] for box in direction_boxes)
    tallest = max(box[3] - box[1] for box in direction_boxes)
    scale = min(
        (cell_width - border * 2) / widest,
        (cell_height - border * 2) / tallest,
    )
    if scale <= 0:
        return f"skip {species}: {code} frames do not fit {cell_width}x{cell_height}"

    sheet = Image.new("RGBA", sheet_size, (0, 0, 0, 0))
    for clip_name, animation, row_start in clips:
        if row_start is None:
            continue
        frame_count = min(animation["frames"], columns)
        for direction in range(min(directions, animation["directions"])):
            xmin, ymin, xmax, ymax = direction_boxes[direction]
            offset_x = (cell_width - (xmax - xmin) * scale) / 2 - xmin * scale
            offset_y = (cell_height - border) - ymax * scale
            for column in range(columns):
                # Columns outside the real clip repeat from the beginning. This
                # keeps every cel of the sheet occupied, which is what stopped
                # the old Fetish/Council sheets blinking out mid-walk.
                frame = column % frame_count
                image, box = composite_frame(animation, direction, frame, with_box=True)
                width = max(1, round(image.width * scale))
                height = max(1, round(image.height * scale))
                image = image.resize(
                    (width, height),
                    Image.LANCZOS if scale < 1 else Image.NEAREST,
                )
                left = column * cell_width + round(box[0] * scale + offset_x)
                top = (row_start + direction) * cell_height + round(box[1] * scale + offset_y)
                if (left < column * cell_width or top < (row_start + direction) * cell_height
                        or left + width > (column + 1) * cell_width
                        or top + height > (row_start + direction + 1) * cell_height):
                    raise ValueError(f"{species} {clip_name} frame {column} does not fit its cell")
                sheet.alpha_composite(image, (left, top))

    save_sheet(sheet, destination)
    check = Image.open(destination).size
    assert check == sheet_size, f"{out_name} changed size {sheet_size} -> {check}"
    layer_counts = [len(animation["cof"]["layers"]) for _, animation, _ in clips]
    return (f"{species:16s} {code:3s} {out_name:24s} {check[0]}x{check[1]} cell {cell_width}x{cell_height} "
            f"idle {min(idle_source['frames'], columns)}f walk {min(walk['frames'], columns)}f "
            f"attack {min(attack['frames'], columns) if attack else 0}f "
            f"cof {'/'.join(str(count) for count in layer_counts)} layers")


ACT1_BORDER = 2


def build_act1_species(source: Path, species: str) -> str:
    """Build one Act I family's walk and attack bands from its own COFs."""
    return build_two_band_species(source, species, ACT1_SPECIES)


def build_four_band_species(source: Path, species: str) -> str:
    """Build one Act I family's idle, walk, attack and death bands from its COFs.

    All four bands share one scale and one DCC-space origin per facing, so the
    creature does not hop or slide when it changes state. Rows 0-7 hold the
    neutral clip, 8-15 the walk, 16-23 the attack and 24-31 the death.
    """
    code, out_name, columns, cell_width, cell_height, cof_names = FOUR_BAND_SPECIES[species]
    monster_dir = source / "global" / "monsters" / code
    clips: list[tuple[str, dict, int]] = []
    for band, (mode, cof_name) in enumerate(zip(("nu", "wl", "a1", "dt"), cof_names)):
        animation = load_cof_animation(monster_dir, code, mode, cof_name)
        if animation is None:
            return f"skip {species}: no {mode} clip {code}/{cof_name}"
        clips.append((mode, animation, band * 8))
    dead_cof = FOUR_BAND_DEAD_COF.get(species)
    dead_animation = None
    if dead_cof:
        dead_animation = load_cof_animation(monster_dir, code, "dd", dead_cof)
        if dead_animation is None:
            return f"skip {species}: no dd clip {code}/{dead_cof}"

    direction_sets = [animation["directions"] for _, animation, _ in clips]
    if dead_animation is not None:
        direction_sets.append(dead_animation["directions"])
    directions = min([8] + direction_sets)
    if directions < 8:
        return f"skip {species}: {code} has only {directions} directions"

    # The box is the drawn art, not the DCC direction canvas: a canvas can be
    # three times the size of the creature it holds, and scaling to the canvas
    # left the fetish blowpipe a 24x39 speck in a 160x140 cell that the runtime
    # then stretched to its drawn height. The visible bounds also put the feet
    # on the cell's ground line.
    direction_boxes = []
    for direction in range(directions):
        boxes = []
        for _, animation, _ in clips:
            for frame in range(min(animation["frames"], columns)):
                image, box = composite_frame(animation, direction, frame, with_box=True)
                visible = image.getchannel("A").getbbox()
                if visible is None:
                    continue
                boxes.append((box[0] + visible[0], box[1] + visible[1],
                              box[0] + visible[2], box[1] + visible[3]))
        if dead_animation is not None:
            image, box = composite_frame(dead_animation, direction, 0, with_box=True)
            visible = image.getchannel("A").getbbox()
            if visible is not None:
                boxes.append((box[0] + visible[0], box[1] + visible[1],
                              box[0] + visible[2], box[1] + visible[3]))
        if not boxes:
            return f"skip {species}: {code} draws nothing"
        direction_boxes.append((
            min(box[0] for box in boxes), min(box[1] for box in boxes),
            max(box[2] for box in boxes), max(box[3] for box in boxes),
        ))
    widest = max(box[2] - box[0] for box in direction_boxes)
    tallest = max(box[3] - box[1] for box in direction_boxes)
    scale = min(
        (cell_width - ACT1_BORDER * 2) / widest,
        (cell_height - ACT1_BORDER * 2) / tallest,
    )
    if scale <= 0:
        return f"skip {species}: {code} frames do not fit {cell_width}x{cell_height}"

    sheet = Image.new("RGBA", (columns * cell_width, 8 * len(clips) * cell_height), (0, 0, 0, 0))
    for clip_name, animation, row_start in clips:
        frame_count = max(1, min(animation["frames"], columns))
        for direction in range(min(directions, animation["directions"])):
            xmin, ymin, xmax, ymax = direction_boxes[direction]
            offset_x = (cell_width - (xmax - xmin) * scale) / 2 - xmin * scale
            offset_y = (cell_height - ACT1_BORDER) - ymax * scale
            for column in range(columns):
                # A clip shorter than the sheet repeats its own cels, except the
                # death clip: that one holds its last cel, or a beast whose fall
                # runs fourteen cels would stand up again in the spare five.
                source_animation = animation
                if column < frame_count:
                    frame = column
                elif clip_name == "dt" and dead_animation is not None:
                    source_animation = dead_animation
                    frame = 0
                elif clip_name == "dt":
                    frame = frame_count - 1
                else:
                    frame = column % frame_count
                image, box = composite_frame(source_animation, direction, frame, with_box=True)
                visible = image.getchannel("A").getbbox()
                if visible is None:
                    continue
                image = image.crop(visible)
                width = max(1, round(image.width * scale))
                height = max(1, round(image.height * scale))
                # Shrink with LANCZOS when the cell is smaller than the art,
                # but grow with NEAREST: a smooth grow leaves an anti-aliased
                # halo of semi-transparent pixels around the small cels (the
                # fetish blowpipe), which the palette quantiser then turns into
                # noisy fringe pixels on the sheet.
                image = image.resize((width, height),
                                     Image.NEAREST if scale >= 1 else Image.LANCZOS)
                left = column * cell_width + round((box[0] + visible[0]) * scale + offset_x)
                top = (row_start + direction) * cell_height + round((box[1] + visible[1]) * scale + offset_y)
                if (left < column * cell_width or top < (row_start + direction) * cell_height
                        or left + width > (column + 1) * cell_width
                        or top + height > (row_start + direction + 1) * cell_height):
                    raise ValueError(f"{species} {clip_name} frame {column} does not fit its cell")
                sheet.alpha_composite(image, (left, top))

    if species == "wraith":
        sheet = clear_black_pixels(sheet)
    elif species == "giantMosquito":
        sheet = fade_mosquito_wings(sheet)
    destination = ASSET_ROOT / out_name
    save_sheet(sheet, destination)
    counts = {name: max(1, min(animation["frames"], columns)) for name, animation, _ in clips}
    return (f"{species:16s} {code:3s} {out_name:24s} {sheet.width}x{sheet.height} "
            f"cell {cell_width}x{cell_height} idle {counts['nu']}f walk {counts['wl']}f "
            f"attack {counts['a1']}f death {counts['dt']}f")


PANTHER_WOMAN_CLIPS = {
    "idle": ("nu", "pwnu1ht.cof"),
    "walk": ("wl", "pwwl1ht.cof"),
    "attack": ("a1", "pwa11ht.cof"),
    "death": ("dt", "pwdthth.cof"),
}


def panther_woman_clip(monster_dir: Path, band: str) -> dict | None:
    mode, cof_name = PANTHER_WOMAN_CLIPS[band]
    return load_cof_animation(monster_dir, "PW", mode, cof_name)


def panther_woman_walk_geometry(monster_dir: Path, columns: int,
                                cell_width: int, cell_height: int):
    """The walk/attack scale and per-direction union box shared by all bands."""
    clips = [panther_woman_clip(monster_dir, "walk"), panther_woman_clip(monster_dir, "attack")]
    if any(clip is None for clip in clips):
        return None
    directions = min([8] + [clip["directions"] for clip in clips])
    direction_boxes = []
    for direction in range(directions):
        boxes = []
        for clip in clips:
            for frame in range(clip["frames"]):
                _, box = composite_frame(clip, direction, frame, with_box=True)
                boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
        direction_boxes.append((
            min(box[0] for box in boxes), min(box[1] for box in boxes),
            max(box[2] for box in boxes), max(box[3] for box in boxes),
        ))
    widest = max(box[2] - box[0] for box in direction_boxes)
    tallest = max(box[3] - box[1] for box in direction_boxes)
    scale = min(
        (cell_width - ACT1_BORDER * 2) / widest,
        (cell_height - ACT1_BORDER * 2) / tallest,
    )
    return direction_boxes, scale


def append_panther_woman_idle(source: Path, sheet_path: Path,
                              columns: int, cell_height: int) -> str:
    """Append PW's layered neutral clip as rows 16-23, using the walk transform."""
    if not sheet_path.is_file():
        return "skip huntress: panther-woman.png is missing"
    sheet = Image.open(sheet_path).convert("RGBA")
    cell_width = sheet.width // columns
    base_height = 16 * cell_height
    if sheet.height not in (base_height, 24 * cell_height):
        return f"skip huntress: unexpected atlas height {sheet.height}"
    monster_dir = source / "global" / "monsters" / "PW"
    idle = panther_woman_clip(monster_dir, "idle")
    geometry = panther_woman_walk_geometry(monster_dir, columns, cell_width, cell_height)
    if idle is None or geometry is None:
        return "skip huntress: PW layered idle/walk clip is incomplete"
    direction_boxes, scale = geometry
    if scale <= 0:
        return "skip huntress: PW layered clips do not fit the cell"

    painted = Image.new("RGBA", (sheet.width, 24 * cell_height), (0, 0, 0, 0))
    painted.alpha_composite(sheet.crop((0, 0, sheet.width, base_height)), (0, 0))
    frame_count = max(1, idle["frames"])
    directions = min(8, idle["directions"])
    for direction in range(directions):
        xmin, ymin, xmax, ymax = direction_boxes[direction]
        offset_x = (cell_width - (xmax - xmin) * scale) / 2 - xmin * scale
        offset_y = (cell_height - ACT1_BORDER) - ymax * scale
        for column in range(columns):
            image, box = composite_frame(idle, direction, column % frame_count, with_box=True)
            width = max(1, round(box[2] * scale))
            height = max(1, round(box[3] * scale))
            image = image.resize((width, height), Image.LANCZOS)
            left = column * cell_width + round(box[0] * scale + offset_x)
            top = (16 + direction) * cell_height + round(box[1] * scale + offset_y)
            if (left < column * cell_width or top < (16 + direction) * cell_height
                    or left + width > (column + 1) * cell_width
                    or top + height > (17 + direction) * cell_height):
                raise ValueError(f"huntress idle frame {column} does not fit its cell")
            painted.alpha_composite(image, (left, top))
    painted.save(sheet_path, optimize=True)
    return (f"{'huntress':16s} PW  panther-woman.png        {painted.width}x{painted.height} "
            f"idle {min(frame_count, columns)}f x {directions} dirs (COF)")


def build_panther_woman(source: Path) -> str:
    """Rebuild the full 32-row panther-woman atlas from the layered COF clips.

    The base builder writes a fresh 16-row walk/attack sheet, the layered neutral
    clip fills rows 16-23 with the walk-band transform, and the death helper
    appends rows 24-31 from PW's layered death COF. An older sheet on disk is
    overwritten by the fresh base, so all four bands always come from source.
    """
    message = build_two_band_species(source, "pantherWoman", ACT2_SPECIES)
    if message.startswith("skip"):
        return message
    destination = ASSET_ROOT / ACT2_SPECIES["pantherWoman"][1]
    idle_message = append_panther_woman_idle(source, destination, 16, 160)
    if idle_message.startswith("skip"):
        return f"skip pantherWoman: {idle_message}"
    import add_enemy_death_blocks as death_tool
    death_message = death_tool.build(source, "slinger")
    if death_message.startswith("skip"):
        return f"skip pantherWoman: {death_message}"
    return "\n".join((message, idle_message, death_message))


def build_act2_species(source: Path, species: str) -> str:
    """Build one Act II family's walk and attack bands from its own COFs."""
    if species == "pantherWoman":
        return build_panther_woman(source)
    return build_two_band_species(source, species, ACT2_SPECIES)


def build_act3_species(source: Path, species: str) -> str:
    """Build one Act III family's walk and attack bands from its own COFs."""
    return build_two_band_species(source, species, ACT3_SPECIES)


def build_act4_species(source: Path, species: str) -> str:
    """Build one Act IV family's walk and attack bands from its own COFs."""
    return build_two_band_species(source, species, ACT4_SPECIES)


def build_act5_species(source: Path, species: str) -> str:
    """Build one Act V family's walk and attack bands from its own COFs."""
    return build_two_band_species(source, species, ACT5_SPECIES)


def build_two_band_species(source: Path, species: str,
                           table: dict[str, tuple[str, str, int, int, int, tuple[str, str | None]]]) -> str:
    """Build one family's walk and attack bands from its own COFs.

    Both bands share one scale and one DCC-space origin per facing, so the
    creature does not hop when it changes from walking to striking. A family
    with no attack COF gets eight walk rows and plays them for both states.
    """
    code, out_name, columns, cell_width, cell_height, (walk_cof, attack_cof) = table[species]
    monster_dir = source / "global" / "monsters" / code
    walk = load_cof_animation(monster_dir, code, "wl", walk_cof)
    if walk is None:
        return f"skip {species}: no layered walk {code}/{walk_cof}"
    attack = load_cof_animation(monster_dir, code, "a1", attack_cof) if attack_cof else None
    clips: list[tuple[str, dict]] = [("walk", walk)]
    if attack is not None:
        clips.append(("attack", attack))

    directions = min([8] + [animation["directions"] for _, animation in clips])
    if directions < 8:
        return f"skip {species}: {code} has only {directions} directions"

    direction_boxes = []
    for direction in range(directions):
        boxes = []
        for _, animation in clips:
            # Union every real frame, including frames a long clip samples into
            # its shortened atlas row, so the widest lunge still fits the cell.
            for frame in range(animation["frames"]):
                _, box = composite_frame(animation, direction, frame, with_box=True)
                boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
        direction_boxes.append((
            min(box[0] for box in boxes), min(box[1] for box in boxes),
            max(box[2] for box in boxes), max(box[3] for box in boxes),
        ))
    widest = max(box[2] - box[0] for box in direction_boxes)
    tallest = max(box[3] - box[1] for box in direction_boxes)
    scale = min(
        (cell_width - ACT1_BORDER * 2) / widest,
        (cell_height - ACT1_BORDER * 2) / tallest,
    )
    if scale <= 0:
        return f"skip {species}: {code} frames do not fit {cell_width}x{cell_height}"

    sheet = Image.new("RGBA", (columns * cell_width, 8 * len(clips) * cell_height), (0, 0, 0, 0))
    for clip_index, (clip_name, animation) in enumerate(clips):
        frames = max(1, animation["frames"])
        for direction in range(min(directions, animation["directions"])):
            xmin, ymin, xmax, ymax = direction_boxes[direction]
            offset_x = (cell_width - (xmax - xmin) * scale) / 2 - xmin * scale
            offset_y = (cell_height - ACT1_BORDER) - ymax * scale
            for column in range(columns):
                # A clip longer than the atlas row (the Panther Women's attack
                # runs 22 cels into 16 columns) is sampled across its whole
                # length so the strike and lunge are kept; a shorter clip
                # repeats instead of leaving empty columns.
                if frames >= columns:
                    source_frame = 0 if columns <= 1 else round(column * (frames - 1) / (columns - 1))
                else:
                    source_frame = column % frames
                image, box = composite_frame(animation, direction, source_frame, with_box=True)
                width = max(1, round(image.width * scale))
                height = max(1, round(image.height * scale))
                image = image.resize(
                    (width, height),
                    Image.LANCZOS if scale < 1 else Image.NEAREST,
                )
                left = column * cell_width + round(box[0] * scale + offset_x)
                top = (clip_index * 8 + direction) * cell_height + round(box[1] * scale + offset_y)
                if (left < column * cell_width or top < (clip_index * 8 + direction) * cell_height
                        or left + width > (column + 1) * cell_width
                        or top + height > (clip_index * 8 + direction + 1) * cell_height):
                    raise ValueError(f"{species} {clip_name} frame {column} does not fit its cell")
                sheet.alpha_composite(image, (left, top))

    destination = ASSET_ROOT / out_name
    save_sheet(sheet, destination)
    counts = {name: max(1, min(animation["frames"], columns)) for name, animation in clips}
    return (f"{species:16s} {code:3s} {out_name:24s} {sheet.width}x{sheet.height} "
            f"cell {cell_width}x{cell_height} walk {counts['walk']}f "
            f"attack {counts.get('attack', 0)}f")


MEPHISTO_COLUMNS = 18
MEPHISTO_CELL_WIDTH = 307
MEPHISTO_CELL_HEIGHT = 309
MEPHISTO_BORDER = 2
MEPHISTO_BLOCKS = (("nu", 0), ("wl", 8), ("a1", 16))


def find_layer_dc6(monster_dir: Path, code: str, layer: str, mode: str,
                   wclass: str) -> Path | None:
    """Find the DC6 for one COF component, preferring its lit variant.

    Mephisto is one of the classic monsters whose composite layers were never
    converted to DCC in the D2R extraction: `MP/tr`, `MP/ra` and `MP/la` hold
    DC6 clips instead. The COF still records the same layer order as a DCC
    monster, so the only difference is the decoder used for each layer.
    """
    layer_dir = monster_dir / layer
    if not layer_dir.is_dir():
        return None
    prefix = f"{code.lower()}{layer.lower()}"
    suffix = f"{wclass.lower()}.dc6"
    candidates: list[tuple[int, str, Path]] = []
    for path in layer_dir.glob("*.dc6"):
        name = path.name.lower()
        if not name.startswith(prefix) or mode not in name or not name.endswith(suffix):
            continue
        candidates.append((0 if "lit" in name else 1, name, path))
    return sorted(candidates)[0][2] if candidates else None


def load_cof_dc6_animation(monster_dir: Path, code: str, mode: str) -> dict | None:
    """Load one Mephisto COF whose layers are classic DC6 cels."""
    cof_path = monster_dir / "cof" / f"{code.lower()}{mode}hth.cof"
    if not cof_path.is_file():
        return None
    try:
        cof = parse_cof(cof_path)
    except ValueError:
        return None
    layers = {}
    for component, wclass in cof["layers"]:
        if not 0 <= component < len(COMPOSIT_ROWS):
            return None
        path = find_layer_dc6(monster_dir, code, COMPOSIT_ROWS[component], mode, wclass)
        if path is None:
            return None
        try:
            layers[component] = dc6.parse(path.read_bytes())
        except ValueError:
            return None
    if not layers:
        return None
    frames = min([cof["frames"]] + [layer["frames_per_dir"] for layer in layers.values()])
    directions = min([cof["directions"]] + [layer["directions"] for layer in layers.values()])
    return {"cof": cof, "layers": layers, "frames": frames, "directions": directions}


def composite_dc6_frame(animation: dict, direction_index: int, frame_index: int,
                        with_box: bool = False):
    """Flatten one DC6 COF frame in its recorded back-to-front order.

    DC6 stores a cel's top-left as `offsetX/offsetY`, so unlike the DCC path the
    layer boxes can be unioned directly. Index 0 is transparent.
    """
    cof = animation["cof"]
    layers = animation["layers"]
    frame_index = min(frame_index, animation["frames"] - 1)
    layer_count = len(cof["layers"])
    order_start = (direction_index * cof["frames"] + frame_index) * layer_count
    order = cof["order"][order_start:order_start + layer_count]
    boxes = []
    for component in order:
        layer = layers.get(component)
        if layer is not None and direction_index < layer["directions"]:
            frame = layer["frames"][direction_index * layer["frames_per_dir"] + frame_index]
            boxes.append((frame["offsetX"], frame["offsetY"],
                          frame["offsetX"] + frame["width"],
                          frame["offsetY"] + frame["height"]))
    if not boxes:
        empty = Image.new("RGBA", (1, 1), (0, 0, 0, 0))
        return (empty, (0, 0, 1, 1)) if with_box else empty
    xmin = min(box[0] for box in boxes)
    ymin = min(box[1] for box in boxes)
    xmax = max(box[2] for box in boxes)
    ymax = max(box[3] for box in boxes)
    canvas = Image.new("RGBA", (xmax - xmin, ymax - ymin), (0, 0, 0, 0))
    for component in order:
        layer = layers.get(component)
        if layer is None or direction_index >= layer["directions"]:
            continue
        frame = layer["frames"][direction_index * layer["frames_per_dir"] + frame_index]
        image = dc6.frame_image(frame, CURRENT_PALETTE)
        canvas.alpha_composite(image, (frame["offsetX"] - xmin, frame["offsetY"] - ymin))
    return (canvas, (xmin, ymin, xmax - xmin, ymax - ymin)) if with_box else canvas


def build_mephisto(source: Path) -> str:
    """Rebuild Mephisto from the MP idle, walk and attack DC6 composites.

    The old sheet repeated one neutral pose in all thirteen walk columns, so the
    boss slid across the arena without a step cycle. MP keeps three layers
    (torso, right arm, left arm) as lit DC6 cels, not DCCs, so flatten every COF
    frame in its recorded order and keep the existing 18x24 geometry.
    """
    monster_dir = source / "global" / "monsters" / "MP"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        animations = {}
        for mode in ("nu", "wl", "a1"):
            animation = load_cof_dc6_animation(monster_dir, "MP", mode)
            if animation is None:
                raise ValueError(f"Mephisto {mode} DC6 COF is incomplete")
            if animation["directions"] < 8:
                raise ValueError(f"Mephisto {mode} COF has {animation['directions']} directions")
            animations[mode] = animation

        # Union every clip per facing. The idle, walk and attack blocks then
        # share one DC6-space origin, so the arms cannot make the body jump from
        # frame to frame. Keep the native 1:1 scale: the source cels already fit
        # the 307x309 runtime cell and enlarging them would change his presence.
        direction_boxes = []
        for direction in range(8):
            boxes = []
            for animation in animations.values():
                for frame in range(animation["frames"]):
                    _, box = composite_dc6_frame(animation, direction, frame, with_box=True)
                    boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
            direction_boxes.append((
                min(box[0] for box in boxes), min(box[1] for box in boxes),
                max(box[2] for box in boxes), max(box[3] for box in boxes),
            ))

        widest = max(box[2] - box[0] for box in direction_boxes)
        tallest = max(box[3] - box[1] for box in direction_boxes)
        scale = min(
            1.0,
            (MEPHISTO_CELL_WIDTH - MEPHISTO_BORDER * 2) / widest,
            (MEPHISTO_CELL_HEIGHT - MEPHISTO_BORDER * 2) / tallest,
        )

        sheet = Image.new("RGBA", (MEPHISTO_COLUMNS * MEPHISTO_CELL_WIDTH,
                                   24 * MEPHISTO_CELL_HEIGHT), (0, 0, 0, 0))
        for mode, row_start in MEPHISTO_BLOCKS:
            animation = animations[mode]
            frame_count = min(animation["frames"], MEPHISTO_COLUMNS)
            for direction, (xmin, ymin, xmax, ymax) in enumerate(direction_boxes):
                row = row_start + direction
                # Centre each facing horizontally and keep the original top
                # margin. The old sheet anchored its art at y=3, and the runtime
                # draws the cell as a whole, so preserving that anchor keeps his
                # feet at the same screen height.
                offset_x = (MEPHISTO_CELL_WIDTH - (xmax - xmin) * scale) / 2 - xmin * scale
                offset_y = MEPHISTO_BORDER - ymin * scale
                for column in range(MEPHISTO_COLUMNS):
                    image, box = composite_dc6_frame(animation, direction, column % frame_count,
                                                     with_box=True)
                    width = max(1, round(image.width * scale))
                    height = max(1, round(image.height * scale))
                    left = column * MEPHISTO_CELL_WIDTH + round(box[0] * scale + offset_x)
                    top = row * MEPHISTO_CELL_HEIGHT + round(box[1] * scale + offset_y)
                    if (left < column * MEPHISTO_CELL_WIDTH or top < row * MEPHISTO_CELL_HEIGHT
                            or left + width > (column + 1) * MEPHISTO_CELL_WIDTH
                            or top + height > (row + 1) * MEPHISTO_CELL_HEIGHT):
                        raise ValueError(f"Mephisto {mode} frame {column} does not fit its cell")
                    resample = Image.LANCZOS if scale < 1 else Image.NEAREST
                    sheet.alpha_composite(image.resize((width, height), resample), (left, top))

        destination = ASSET_ROOT / "mephisto.png"
        save_sheet(sheet, destination)
        return (f"{'mephisto':16s} MP  mephisto.png             {sheet.width}x{sheet.height} "
                f"cell {MEPHISTO_CELL_WIDTH}x{MEPHISTO_CELL_HEIGHT} "
                f"idle {min(animations['nu']['frames'], MEPHISTO_COLUMNS)}f "
                f"walk {min(animations['wl']['frames'], MEPHISTO_COLUMNS)}f "
                f"attack {min(animations['a1']['frames'], MEPHISTO_COLUMNS)}f "
                f"cof {len(animations['wl']['cof']['layers'])} dc6 layers")
    finally:
        CURRENT_PALETTE = previous


DIABLO_COLUMNS = 14
DIABLO_CELL_WIDTH = 192
DIABLO_CELL_HEIGHT = 182
DIABLO_BORDER = 2


def build_diablo(source: Path) -> str:
    """Rebuild Diablo from the full layered walk COF.

    The old sheet was cut from the ``TR`` DCC alone. In Diablo II's composite
    system that file is only the torso, which is why the arena drew a horned
    torso with no arms, legs or tail. The D2R extraction keeps those parts as
    the ``ra``, ``la`` and ``lg`` layers the walk COF lists, so every frame is
    flattened in the COF's recorded back-to-front order instead.

    One shared DCC-space origin keeps the walk from jittering, and the cell is
    the 192x182 size the runtime declares for Diablo.
    """
    monster_dir = source / "global" / "monsters" / "DI"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        walk = load_cof_animation(monster_dir, "DI", "wl", "diwlhth.cof")
        if walk is None:
            raise ValueError("DI walk COF is incomplete")
        if walk["directions"] < 8:
            raise ValueError(f"DI walk COF has {walk['directions']} directions")

        frame_count = walk["frames"]
        # Frame boxes are in DCC space; every direction has its own view extents,
        # so union the frames per direction instead of across all eight views.
        direction_boxes = []
        for direction in range(8):
            boxes = []
            for frame in range(frame_count):
                _, box = composite_frame(walk, direction, frame, with_box=True)
                boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
            direction_boxes.append((
                min(box[0] for box in boxes), min(box[1] for box in boxes),
                max(box[2] for box in boxes), max(box[3] for box in boxes),
            ))
        # One shared scale keeps every facing the same size; the widest view and
        # the tallest view decide how much of the cell the sprite can use.
        widest = max(box[2] - box[0] for box in direction_boxes)
        tallest = max(box[3] - box[1] for box in direction_boxes)
        scale = min(
            (DIABLO_CELL_WIDTH - DIABLO_BORDER * 2) / widest,
            (DIABLO_CELL_HEIGHT - DIABLO_BORDER * 2) / tallest,
        )

        sheet = Image.new("RGBA", (DIABLO_COLUMNS * DIABLO_CELL_WIDTH, 8 * DIABLO_CELL_HEIGHT),
                          (0, 0, 0, 0))
        for direction, (xmin, ymin, xmax, ymax) in enumerate(direction_boxes):
            # Centre each facing horizontally and stand it on the cell's baseline
            # so the walk cycle keeps its feet planted.
            offset_x = (DIABLO_CELL_WIDTH - (xmax - xmin) * scale) / 2 - xmin * scale
            offset_y = (DIABLO_CELL_HEIGHT - DIABLO_BORDER) - ymax * scale
            for column in range(DIABLO_COLUMNS):
                image, box = composite_frame(walk, direction, column % frame_count, with_box=True)
                width = max(1, round(image.width * scale))
                height = max(1, round(image.height * scale))
                left = column * DIABLO_CELL_WIDTH + round(box[0] * scale + offset_x)
                top = direction * DIABLO_CELL_HEIGHT + round(box[1] * scale + offset_y)
                if (left < column * DIABLO_CELL_WIDTH or top < direction * DIABLO_CELL_HEIGHT
                        or left + width > (column + 1) * DIABLO_CELL_WIDTH
                        or top + height > (direction + 1) * DIABLO_CELL_HEIGHT):
                    raise ValueError("Diablo frame does not fit its cell")
                sheet.alpha_composite(image.resize((width, height), Image.LANCZOS), (left, top))

        destination = ASSET_ROOT / "diablo.png"
        save_sheet(sheet, destination)
        return (f"{'diablo':16s} DI  diablo.png               {sheet.width}x{sheet.height} "
                f"cell {DIABLO_CELL_WIDTH}x{DIABLO_CELL_HEIGHT} walk {frame_count}f "
                f"cof {len(walk['cof']['layers'])} layers")
    finally:
        CURRENT_PALETTE = previous


BAAL_COLUMNS = 14
BAAL_CELL_WIDTH = 184
BAAL_CELL_HEIGHT = 179
BAAL_BORDER = 2
BAAL_FRAME_COUNTS = {"nu": 12, "wl": 12, "a1": 14}
BAAL_BLOCKS = (("nu", 0), ("wl", 8), ("a1", 16))


def build_baal(source: Path) -> str:
    """Rebuild Baal from his layered idle, walk and attack COFs.

    The old sheet was decoded from ``42TR...dcc`` alone. In the composite
    system that file is only the torso, so the arena drew a floating blue body
    with detached limbs and no bone crown. His COFs list six layers - torso,
    head, legs, both arms and an overlay - so flatten them in the recorded
    back-to-front order with one shared scale and one DCC-space origin per
    facing to keep the walk planted and jitter-free.
    """
    monster_dir = source / "global" / "monsters" / "42"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        animations = {}
        for mode in ("nu", "wl", "a1"):
            animation = load_cof_animation(monster_dir, "42", mode)
            if animation is None:
                raise ValueError(f"Baal {mode} COF is incomplete")
            if animation["directions"] < 8:
                raise ValueError(f"Baal {mode} COF has {animation['directions']} directions")
            animations[mode] = animation

        # Frame boxes are in DCC space; union each facing across idle, walk and
        # attack so the three blocks share one origin.
        direction_boxes = []
        for direction in range(8):
            boxes = []
            for mode, count in BAAL_FRAME_COUNTS.items():
                animation = animations[mode]
                for frame in range(min(count, animation["frames"])):
                    _, box = composite_frame(animation, direction, frame, with_box=True)
                    boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
            direction_boxes.append((
                min(box[0] for box in boxes), min(box[1] for box in boxes),
                max(box[2] for box in boxes), max(box[3] for box in boxes),
            ))
        # One shared scale keeps every facing the same size; the widest view and
        # the tallest view decide how much of the cell the sprite can use.
        widest = max(box[2] - box[0] for box in direction_boxes)
        tallest = max(box[3] - box[1] for box in direction_boxes)
        scale = min(
            (BAAL_CELL_WIDTH - BAAL_BORDER * 2) / widest,
            (BAAL_CELL_HEIGHT - BAAL_BORDER * 2) / tallest,
        )

        sheet = Image.new("RGBA", (BAAL_COLUMNS * BAAL_CELL_WIDTH, 24 * BAAL_CELL_HEIGHT),
                          (0, 0, 0, 0))
        for mode, row_start in BAAL_BLOCKS:
            animation = animations[mode]
            frame_count = min(BAAL_FRAME_COUNTS[mode], animation["frames"], BAAL_COLUMNS)
            for direction, (xmin, ymin, xmax, ymax) in enumerate(direction_boxes):
                row = row_start + direction
                # Centre each facing horizontally and stand it on the cell's
                # baseline so the walk cycle keeps its feet planted.
                offset_x = (BAAL_CELL_WIDTH - (xmax - xmin) * scale) / 2 - xmin * scale
                offset_y = (BAAL_CELL_HEIGHT - BAAL_BORDER) - ymax * scale
                for column in range(frame_count):
                    image, box = composite_frame(animation, direction, column, with_box=True)
                    width = max(1, round(image.width * scale))
                    height = max(1, round(image.height * scale))
                    left = column * BAAL_CELL_WIDTH + round(box[0] * scale + offset_x)
                    top = row * BAAL_CELL_HEIGHT + round(box[1] * scale + offset_y)
                    if (left < column * BAAL_CELL_WIDTH or top < row * BAAL_CELL_HEIGHT
                            or left + width > (column + 1) * BAAL_CELL_WIDTH
                            or top + height > (row + 1) * BAAL_CELL_HEIGHT):
                        raise ValueError(f"Baal {mode} frame {column} does not fit its cell")
                    sheet.alpha_composite(image.resize((width, height), Image.LANCZOS), (left, top))

        destination = ASSET_ROOT / "baal.png"
        save_sheet(sheet, destination)
        return (f"{'baal':16s} 42  baal.png                {sheet.width}x{sheet.height} "
                f"cell {BAAL_CELL_WIDTH}x{BAAL_CELL_HEIGHT} "
                f"idle {BAAL_FRAME_COUNTS['nu']}f walk {BAAL_FRAME_COUNTS['wl']}f "
                f"attack {BAAL_FRAME_COUNTS['a1']}f "
                f"cof {len(animations['wl']['cof']['layers'])} layers")
    finally:
        CURRENT_PALETTE = previous


DURIEL_COLUMNS = 16
DURIEL_CELL_WIDTH = 256
DURIEL_CELL_HEIGHT = 240
DURIEL_BORDER = 4
# mode -> (first row of its eight-row band, the columns the runtime plays from
# it). Duriel is an idle-tail boss with a death band: walk 0-7, attack 8-15,
# idle 16-23 and the death rows the runtime reads from the sheet's last rows.
DURIEL_BLOCKS = (("wl", 0, 16), ("a1", 8, 10), ("nu", 16, 12), ("dt", 24, 16))


def duriel_block_frames(mode: str, animation: dict) -> list[int]:
    """The source frame that sits in each of the sheet's sixteen columns."""
    frames = animation["frames"]
    if mode == "dt" and frames > DURIEL_COLUMNS:
        # The runtime plays sixteen columns across the death animation, so sample
        # the whole fall: Duriel's clip runs twenty-five frames and ends in a
        # heap, and every one of its frames moves.
        return [round(column * (frames - 1) / (DURIEL_COLUMNS - 1))
                for column in range(DURIEL_COLUMNS)]
    if mode == "a1" and frames < DURIEL_COLUMNS:
        # Swing, then hold the follow-through instead of blinking out.
        return [min(column, frames - 1) for column in range(DURIEL_COLUMNS)]
    return [column % frames for column in range(DURIEL_COLUMNS)]


def build_duriel(source: Path) -> str:
    """Rebuild Duriel's whole atlas from his layered COFs.

    Duriel is four drawn parts - torso, both scythe arms and the pale abdomen -
    flattened by `duwlhth`, `dua1hth`, `dunuhth` and `dudthth`. Importing only
    the torso DCC left the boss with half a body in his attack, idle and death
    bands, and packing each band on its own scale made him grow and shrink
    between them, so all four clips are packed here with one origin and one
    scale per facing.
    """
    monster_dir = source / "global" / "monsters" / "DU"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        animations = {}
        for mode, _, _ in DURIEL_BLOCKS:
            animation = load_cof_animation(monster_dir, "DU", mode)
            if animation is None:
                raise ValueError(f"Duriel {mode} COF is incomplete")
            if animation["directions"] < 8:
                raise ValueError(f"Duriel {mode} COF has {animation['directions']} directions")
            animations[mode] = animation

        # Frame boxes are in DCC space; union each facing across all four clips
        # so the boss keeps one origin whether he walks, swings, waits or falls.
        direction_boxes = []
        for direction in range(8):
            boxes = []
            for mode, _, _ in DURIEL_BLOCKS:
                animation = animations[mode]
                for frame in range(animation["frames"]):
                    _, box = composite_frame(animation, direction, frame, with_box=True)
                    boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
            direction_boxes.append((
                min(box[0] for box in boxes), min(box[1] for box in boxes),
                max(box[2] for box in boxes), max(box[3] for box in boxes),
            ))

        # One shared scale keeps every facing the same size and every clip the
        # same boss; the widest view and the tallest view decide how much of the
        # cell the sprite can use.
        widest = max(box[2] - box[0] for box in direction_boxes)
        tallest = max(box[3] - box[1] for box in direction_boxes)
        scale = min(
            (DURIEL_CELL_WIDTH - DURIEL_BORDER * 2) / widest,
            (DURIEL_CELL_HEIGHT - DURIEL_BORDER * 2) / tallest,
        )

        rows = max(row_start for _, row_start, _ in DURIEL_BLOCKS) + 8
        sheet = Image.new("RGBA", (DURIEL_COLUMNS * DURIEL_CELL_WIDTH,
                                   rows * DURIEL_CELL_HEIGHT), (0, 0, 0, 0))
        for mode, row_start, _ in DURIEL_BLOCKS:
            animation = animations[mode]
            source_frames = duriel_block_frames(mode, animation)
            for direction, (xmin, ymin, xmax, ymax) in enumerate(direction_boxes):
                row = row_start + direction
                # Centre each facing horizontally and stand it on the cell's
                # baseline so the boss keeps his feet planted.
                offset_x = (DURIEL_CELL_WIDTH - (xmax - xmin) * scale) / 2 - xmin * scale
                offset_y = (DURIEL_CELL_HEIGHT - DURIEL_BORDER) - ymax * scale
                for column, frame in enumerate(source_frames):
                    image, box = composite_frame(animation, direction, frame, with_box=True)
                    width = max(1, round(image.width * scale))
                    height = max(1, round(image.height * scale))
                    left = column * DURIEL_CELL_WIDTH + round(box[0] * scale + offset_x)
                    top = row * DURIEL_CELL_HEIGHT + round(box[1] * scale + offset_y)
                    if (left < column * DURIEL_CELL_WIDTH or top < row * DURIEL_CELL_HEIGHT
                            or left + width > (column + 1) * DURIEL_CELL_WIDTH
                            or top + height > (row + 1) * DURIEL_CELL_HEIGHT):
                        raise ValueError(f"Duriel {mode} frame {column} does not fit its cell")
                    sheet.alpha_composite(image.resize((width, height), Image.LANCZOS), (left, top))

        destination = ASSET_ROOT / "duriel.png"
        save_sheet(sheet, destination)
        return (f"{'duriel':16s} DU  duriel.png               {sheet.width}x{sheet.height} "
                f"cell {DURIEL_CELL_WIDTH}x{DURIEL_CELL_HEIGHT} "
                f"walk {animations['wl']['frames']}f attack {animations['a1']['frames']}f "
                f"idle {animations['nu']['frames']}f death {animations['dt']['frames']}f "
                f"cof {len(animations['wl']['cof']['layers'])} layers")
    finally:
        CURRENT_PALETTE = previous


SAND_MAGGOT_COLUMNS = 18
SAND_MAGGOT_CELL = 120
SAND_MAGGOT_BLOCKS = (("wl", 8, 0), ("a1", 18, 8), ("a2", 10, 16), ("s1", 12, 24),
                      ("nu", 8, 32))


def build_sand_maggot(source: Path) -> str:
    """Rebuild the Sand Maggot with its bite, poison spit, burrow and idle bands.

    The old sheet held only the walk and ``a1`` bite, so the arena had no
    original art for either the goo spit or the ``s1`` burrow.  Diablo II keeps
    those as separate COF/DCC animations; stack the walk, bite, spit, burrow and
    ``nu`` neutral sequences into one forty-row atlas, which is the layout the
    runtime's ``sandMaggot`` row count expects, so it can select a block without
    swapping images.  ``s1`` is a layered COF (body plus the dirt spray), so it
    is flattened the same way as the boss composites above.
    """
    monster_dir = source / "global" / "monsters" / "sm"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    # `units/pal.dat` stores its triples BGR: read straight in, the maggot and
    # the queen both come out cold blue instead of the rust-brown brood the game
    # draws, which is the colour Coldworm is already built with.
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        animations = {
            "wl": dcc.parse((monster_dir / "tr" / "smtrlitwlhth.dcc").read_bytes()),
            "a1": dcc.parse((monster_dir / "tr" / "smtrlita1hth.dcc").read_bytes()),
            "a2": dcc.parse((monster_dir / "tr" / "smtrlita2hth.dcc").read_bytes()),
            "s1": load_cof_animation(monster_dir, "SM", "s1"),
            "nu": dcc.parse((monster_dir / "tr" / "smtrlitnuhth.dcc").read_bytes()),
        }
        if animations["s1"] is None:
            raise ValueError("SM burrow COF is incomplete")

        sheet = Image.new(
            "RGBA",
            (SAND_MAGGOT_COLUMNS * SAND_MAGGOT_CELL, 40 * SAND_MAGGOT_CELL),
            (0, 0, 0, 0),
        )

        def paste(image: Image.Image, column: int, row: int) -> None:
            scaled = fit_into(image, SAND_MAGGOT_CELL, SAND_MAGGOT_CELL)
            left = column * SAND_MAGGOT_CELL + (SAND_MAGGOT_CELL - scaled.width) // 2
            top = row * SAND_MAGGOT_CELL + (SAND_MAGGOT_CELL - scaled.height) // 2
            sheet.alpha_composite(scaled, (left, top))

        frame_counts = {}
        for mode, frame_count, row_start in SAND_MAGGOT_BLOCKS:
            animation = animations[mode]
            directions = min(8, animation["directions"])
            frames = min(frame_count, animation["frames"] if mode == "s1" else animation["frames_per_dir"])
            frame_counts[mode] = frames
            for direction in range(directions):
                for frame in range(frames):
                    cel = (composite_frame(animation, direction, frame)
                           if mode == "s1" else frame_crop(animation, direction, frame))
                    paste(cel, frame, row_start + direction)

        destination = ASSET_ROOT / "maggot.png"
        save_sheet(sheet, destination)
        return (f"{'sandMaggot':16s} SM  maggot.png              {sheet.width}x{sheet.height} "
                f"cell {SAND_MAGGOT_CELL}x{SAND_MAGGOT_CELL} "
                f"walk {frame_counts['wl']}f bite {frame_counts['a1']}f "
                f"spit {frame_counts['a2']}f burrow {frame_counts['s1']}f "
                f"idle {frame_counts['nu']}f")
    finally:
        CURRENT_PALETTE = previous


def build_maggot_egg(source: Path) -> str:
    """Build the Sand Maggot Egg atlas from the original ``se`` composite.

    ``senuhth`` is the egg's neutral pulse.  The earlier importer used token
    ``eg``, which is the Eagle monster, so the egg marker rendered as a swarm
    of flies.  Eight direction rows are kept even though the egg is symmetric,
    matching every other enemy sheet in the arena.
    """
    egg_dir = source / "global" / "monsters" / "se"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        animation = load_cof_animation(egg_dir, "se", "nu", "senuhth.cof")
        if animation is None:
            raise ValueError("SE neutral COF is incomplete")
        columns = 12
        cell = 120
        frames = min(10, animation["frames"], columns)
        sheet = Image.new("RGBA", (columns * cell, 8 * cell), (0, 0, 0, 0))
        for direction in range(min(8, animation["directions"])):
            for frame in range(frames):
                image = composite_frame(animation, direction, frame)
                scaled = fit_into(image, cell, cell)
                left = frame * cell + (cell - scaled.width) // 2
                top = direction * cell + (cell - scaled.height) // 2
                sheet.alpha_composite(scaled, (left, top))
        destination = ASSET_ROOT / "maggot-egg.png"
        save_sheet(sheet, destination)
        return (f"{'maggotEgg':16s} SE  maggot-egg.png          {sheet.width}x{sheet.height} "
                f"cell {cell}x{cell} neutral {frames}f")
    finally:
        CURRENT_PALETTE = previous

SKELETON_WALK_COF = "skwl1hs.cof"
SKELETON_ATTACK_COF = "ska11hs.cof"
SKELETON_SCALE = 1
SKELETON_BORDER = 4


def build_skeleton_warrior(source: Path) -> str:
    """Rebuild the melee skeleton from D2R's full SK COF composite.

    `skeleton-warrior.png` serves both the Act I skeleton enemy and the
    necromancer's Raise Skeleton summon. The old sheet came from a magenta-matte
    JPEG rip with only eight walk frames in a sixteen-column atlas. Using only
    the `tr` DCC is not enough either: that is the torso layer, so the runtime
    drew a headless, limbless blob. Load the walk and 1hs attack COFs, composite
    all ten layers (head, torso, legs, arms, weapon and buckler), and use one
    fixed scale and one shared DCC-space origin for both animations.
    """
    monster_dir = source / "global" / "monsters" / "SK"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        walk = load_cof_animation(monster_dir, "SK", "wl", SKELETON_WALK_COF)
        attack = load_cof_animation(monster_dir, "SK", "a1", SKELETON_ATTACK_COF)
        if walk is None or attack is None:
            raise ValueError("SK walk/attack COF is incomplete")
        if walk["directions"] < 8 or attack["directions"] < 8:
            raise ValueError("SK walk/attack does not have eight directions")

        records = []
        boxes = []
        frame_counts = []
        for block, animation in enumerate((walk, attack)):
            frames = min(16, animation["frames"])
            frame_counts.append(frames)
            for direction_index in range(8):
                for frame_index in range(frames):
                    image, box = composite_frame(animation, direction_index, frame_index, with_box=True)
                    records.append((block, direction_index, frame_index, image, box))
                    boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))

        xmin = min(box[0] for box in boxes)
        ymin = min(box[1] for box in boxes)
        xmax = max(box[2] for box in boxes)
        ymax = max(box[3] for box in boxes)
        cell_width = (xmax - xmin) * SKELETON_SCALE + SKELETON_BORDER * 2
        cell_height = (ymax - ymin) * SKELETON_SCALE + SKELETON_BORDER * 2
        sheet = Image.new("RGBA", (16 * cell_width, 16 * cell_height), (0, 0, 0, 0))
        for block, direction_index, frame_index, image, box in records:
            if SKELETON_SCALE != 1:
                image = image.resize((image.width * SKELETON_SCALE, image.height * SKELETON_SCALE),
                                     Image.NEAREST)
            left = (box[0] - xmin) * SKELETON_SCALE + SKELETON_BORDER
            top = (box[1] - ymin) * SKELETON_SCALE + SKELETON_BORDER
            if left < 0 or top < 0 or left + image.width > cell_width or top + image.height > cell_height:
                raise ValueError(f"skeleton frame outside {cell_width}x{cell_height} cell")
            sheet.alpha_composite(image, (frame_index * cell_width + left,
                                          (block * 8 + direction_index) * cell_height + top))
        destination = ASSET_ROOT / "skeleton-warrior.png"
        save_sheet(sheet, destination)
        return (f"skeletonWarrior  SK  skeleton-warrior.png  {sheet.width}x{sheet.height} "
                f"cell {cell_width}x{cell_height} walk {frame_counts[0]}f attack {frame_counts[1]}f "
                f"cof 10/10 layers")
    finally:
        CURRENT_PALETTE = previous


SKELETAL_MAGE_COLUMNS = 16
SKELETAL_MAGE_SCALE = 1
SKELETAL_MAGE_BORDER = 4
SKELETAL_MAGE_ELEMENTS = {
    "cold": ("cld", "skeletal-mage-cold.png"),
    "fire": ("fir", "skeletal-mage-fire.png"),
    "lightning": ("lht", "skeletal-mage-lightning.png"),
    "poison": ("pos", "skeletal-mage-poison.png"),
}
# `composit.txt` rows 8..15 are S1..S8; the mage's hand glow lives in S4 and S5.
# Diablo II draws those layers additively, so their black backdrop is keyed out
# instead of being flattened into the sheet as opaque black.
SKELETAL_MAGE_ADDITIVE_COMPONENTS = frozenset({11, 12})
SKELETAL_MAGE_BLOCKS = ("nu", "wl", "a1")
SKELETAL_MAGE_COFS = ("sknuhth.cof", "skwlhth.cof", "ska1hth.cof")


HORROR_MAGE_COLUMNS = 19
HORROR_MAGE_CELL_WIDTH = 128
HORROR_MAGE_CELL_HEIGHT = 128
HORROR_MAGE_BORDER = 2
# Horror Mage is a skeleton mage with a colored glow on S4/S5. Its death has 19
# cels, so the sheet is 19 columns wide and the living clips repeat to fill it.
HORROR_MAGE_CLIPS = (
    ("nu", "sknuhth.cof"),
    ("wl", "skwlhth.cof"),
    ("a1", "ska1hth.cof"),
    ("dt", "skdthth.cof"),
)


def build_horror_mage(source: Path, element: str = "cld") -> str:
    """Build the Horror Mage idle/walk/attack/death atlas from its SK COFs.

    The S4/S5 hand glow layers are keyed from black to alpha so no black halo
    surrounds the colored magic. Rows 0-7 idle, 8-15 walk, 16-23 attack,
    24-31 death.
    """
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        monster_dir = source / "global" / "monsters" / "SK"
        clips = []
        for band, (mode, cof_name) in enumerate(HORROR_MAGE_CLIPS):
            animation = load_cof_animation(monster_dir, "SK", mode, cof_name, element)
            if animation is None:
                return f"skip horrorMage: no {mode} clip SK/{cof_name}"
            clips.append((mode, animation, band * 8))
        directions = min([8] + [animation["directions"] for _, animation, _ in clips])
        if directions < 8:
            return f"skip horrorMage: SK has only {directions} directions"

        direction_boxes = []
        for direction in range(directions):
            boxes = []
            for _, animation, _ in clips:
                for frame in range(min(animation["frames"], HORROR_MAGE_COLUMNS)):
                    image, box = composite_frame(
                        animation, direction, frame, with_box=True,
                        additive_components=SKELETAL_MAGE_ADDITIVE_COMPONENTS,
                    )
                    visible = image.getchannel("A").getbbox()
                    if visible is None:
                        continue
                    boxes.append((box[0] + visible[0], box[1] + visible[1],
                                  box[0] + visible[2], box[1] + visible[3]))
            if not boxes:
                return "skip horrorMage: SK draws nothing"
            direction_boxes.append((
                min(box[0] for box in boxes), min(box[1] for box in boxes),
                max(box[2] for box in boxes), max(box[3] for box in boxes),
            ))
        widest = max(box[2] - box[0] for box in direction_boxes)
        tallest = max(box[3] - box[1] for box in direction_boxes)
        scale = min(
            (HORROR_MAGE_CELL_WIDTH - HORROR_MAGE_BORDER * 2) / widest,
            (HORROR_MAGE_CELL_HEIGHT - HORROR_MAGE_BORDER * 2) / tallest,
        )
        if scale <= 0:
            return "skip horrorMage: SK frames do not fit the cell"

        sheet = Image.new(
            "RGBA",
            (HORROR_MAGE_COLUMNS * HORROR_MAGE_CELL_WIDTH, 32 * HORROR_MAGE_CELL_HEIGHT),
            (0, 0, 0, 0),
        )
        counts = {}
        for mode, animation, row_start in clips:
            frame_count = max(1, min(animation["frames"], HORROR_MAGE_COLUMNS))
            counts[mode] = frame_count
            for direction in range(min(directions, animation["directions"])):
                xmin, ymin, xmax, ymax = direction_boxes[direction]
                offset_x = (HORROR_MAGE_CELL_WIDTH - (xmax - xmin) * scale) / 2 - xmin * scale
                offset_y = (HORROR_MAGE_CELL_HEIGHT - HORROR_MAGE_BORDER) - ymax * scale
                for column in range(HORROR_MAGE_COLUMNS):
                    if column < frame_count:
                        frame = column
                    elif mode == "dt":
                        frame = frame_count - 1
                    else:
                        frame = column % frame_count
                    image, box = composite_frame(
                        animation, direction, frame, with_box=True,
                        additive_components=SKELETAL_MAGE_ADDITIVE_COMPONENTS,
                    )
                    visible = image.getchannel("A").getbbox()
                    if visible is None:
                        continue
                    image = image.crop(visible)
                    width = max(1, round(image.width * scale))
                    height = max(1, round(image.height * scale))
                    image = image.resize((width, height), Image.LANCZOS)
                    left = column * HORROR_MAGE_CELL_WIDTH + round((box[0] + visible[0]) * scale + offset_x)
                    top = (row_start + direction) * HORROR_MAGE_CELL_HEIGHT + round((box[1] + visible[1]) * scale + offset_y)
                    if (left < column * HORROR_MAGE_CELL_WIDTH
                            or top < (row_start + direction) * HORROR_MAGE_CELL_HEIGHT
                            or left + width > (column + 1) * HORROR_MAGE_CELL_WIDTH
                            or top + height > (row_start + direction + 1) * HORROR_MAGE_CELL_HEIGHT):
                        raise ValueError(f"horrorMage {mode} frame {column} does not fit its cell")
                    sheet.alpha_composite(image, (left, top))

        destination = ASSET_ROOT / "horror-mage.png"
        save_sheet(sheet, destination)
        return (f"horrorMage       SK  horror-mage.png              {sheet.width}x{sheet.height} "
                f"cell {HORROR_MAGE_CELL_WIDTH}x{HORROR_MAGE_CELL_HEIGHT} "
                f"idle {counts['nu']}f walk {counts['wl']}f attack {counts['a1']}f "
                f"death {counts['dt']}f")
    finally:
        CURRENT_PALETTE = previous


def build_skeletal_mages(source: Path) -> list[str]:
    """Build the four elemental skeletal mage atlases from the SK COF composite.

    The mage shares the skeleton body with the warrior, but its s4/s5 layers are
    the colored spell energy that makes it read as a caster. Those layers exist
    in four palette variants, so build one complete idle/walk/attack atlas per
    element instead of recoloring a single sheet at runtime.
    """
    monster_dir = source / "global" / "monsters" / "SK"
    global CURRENT_PALETTE
    previous = CURRENT_PALETTE
    CURRENT_PALETTE = load_units_palette(source / "global" / "palette" / "units" / "pal.dat")
    try:
        records: dict[str, list[tuple[int, int, int, Image.Image, tuple[int, int, int, int]]]] = {}
        boxes: list[tuple[int, int, int, int]] = []
        frame_counts: dict[str, tuple[int, ...]] = {}
        for element, (code, _) in SKELETAL_MAGE_ELEMENTS.items():
            clips = [load_cof_animation(monster_dir, "SK", mode, cof, code)
                     for mode, cof in zip(SKELETAL_MAGE_BLOCKS, SKELETAL_MAGE_COFS)]
            if any(clip is None for clip in clips):
                raise ValueError(f"SK {element} idle/walk/attack COF is incomplete")
            element_records = []
            counts = []
            for block, animation in enumerate(clips):
                frames = min(SKELETAL_MAGE_COLUMNS, animation["frames"])
                counts.append(frames)
                for direction_index in range(8):
                    for frame_index in range(frames):
                        image, box = composite_frame(
                            animation, direction_index, frame_index, with_box=True,
                            additive_components=SKELETAL_MAGE_ADDITIVE_COMPONENTS,
                        )
                        element_records.append((block, direction_index, frame_index, image, box))
                        boxes.append((box[0], box[1], box[0] + box[2], box[1] + box[3]))
            records[element] = element_records
            frame_counts[element] = tuple(counts)

        xmin = min(box[0] for box in boxes)
        ymin = min(box[1] for box in boxes)
        xmax = max(box[2] for box in boxes)
        ymax = max(box[3] for box in boxes)
        cell_width = (xmax - xmin) * SKELETAL_MAGE_SCALE + SKELETAL_MAGE_BORDER * 2
        cell_height = (ymax - ymin) * SKELETAL_MAGE_SCALE + SKELETAL_MAGE_BORDER * 2
        messages = []
        for element, (_, out_name) in SKELETAL_MAGE_ELEMENTS.items():
            sheet = Image.new(
                "RGBA",
                (SKELETAL_MAGE_COLUMNS * cell_width, len(SKELETAL_MAGE_BLOCKS) * 8 * cell_height),
                (0, 0, 0, 0),
            )
            for block, direction_index, frame_index, image, box in records[element]:
                if SKELETAL_MAGE_SCALE != 1:
                    image = image.resize((image.width * SKELETAL_MAGE_SCALE,
                                          image.height * SKELETAL_MAGE_SCALE), Image.NEAREST)
                left = (box[0] - xmin) * SKELETAL_MAGE_SCALE + SKELETAL_MAGE_BORDER
                top = (box[1] - ymin) * SKELETAL_MAGE_SCALE + SKELETAL_MAGE_BORDER
                if left < 0 or top < 0 or left + image.width > cell_width or top + image.height > cell_height:
                    raise ValueError(f"skeletal mage {element} frame outside {cell_width}x{cell_height} cell")
                sheet.alpha_composite(image, (frame_index * cell_width + left,
                                              (block * 8 + direction_index) * cell_height + top))
            destination = ASSET_ROOT / out_name
            save_sheet(sheet, destination)
            messages.append(
                f"skeletalMage{element.capitalize():8s} SK  {out_name:28s} {sheet.width}x{sheet.height} "
                f"cell {cell_width}x{cell_height} idle {frame_counts[element][0]}f "
                f"walk {frame_counts[element][1]}f attack {frame_counts[element][2]}f"
            )
        return messages
    finally:
        CURRENT_PALETTE = previous


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--only", nargs="*", default=None)
    parser.add_argument("--new", action="store_true",
                        help="build the fresh sixteen-row atlases instead of rebuilding")
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--mage", action="store_true",
                        help="build the four elemental skeletal mage atlases")
    parser.add_argument("--horror-mage", nargs="?", const="cld", default=None,
                        choices=["cld", "fir", "lht", "pos"],
                        help="build the Horror Mage idle/walk/attack/death atlas")
    parser.add_argument("--maggot", action="store_true",
                        help="build the Sand Maggot walk/bite/spit/burrow atlas and egg atlas")
    parser.add_argument("--four-band", nargs="*", default=None,
                        help="build the Act I idle/walk/attack/death atlases, or only the named ones")
    parser.add_argument("--act1", nargs="*", default=None,
                        help="build the Act I family atlases, or only the named ones")
    parser.add_argument("--act2", nargs="*", default=None,
                        help="build the Act II family atlases, or only the named ones")
    parser.add_argument("--act3", nargs="*", default=None,
                        help="build the Act III family atlases, or only the named ones")
    parser.add_argument("--act4", nargs="*", default=None,
                        help="build the Act IV family atlases, or only the named ones")
    parser.add_argument("--act5", nargs="*", default=None,
                        help="build the Act V family atlases, or only the named ones")
    parser.add_argument("--optimize", action="store_true",
                        help="re-encode the sheets already on disk at the smaller palette size")
    parser.add_argument("--mosquito-wings", action="store_true",
                        help="fade the Giant Mosquito wings on the sheet already on disk")
    args = parser.parse_args(argv)

    if args.mosquito_wings:
        destination = ASSET_ROOT / "giant-mosquito.png"
        with Image.open(destination) as opened:
            sheet = opened.convert("RGBA")
        fade_mosquito_wings(sheet).save(destination, format="PNG", optimize=True)
        print(f"faded giant-mosquito.png wings: {destination.stat().st_size // 1024} KiB")
        return 0

    if args.optimize:
        sheets = sorted(ASSET_ROOT.glob("*.png"))
        before = sum(path.stat().st_size for path in sheets)
        for path in sheets:
            with Image.open(path) as opened:
                image = opened.convert("RGBA")
            save_sheet(image, path)
        after = sum(path.stat().st_size for path in sheets)
        print(f"optimized {len(sheets)} sheets: {before // 1024} KiB -> {after // 1024} KiB")
        return 0
    global CURRENT_PALETTE

    if args.list:
        for species in sorted(SPECIES):
            print(species, SPECIES[species][0])
        for species in sorted(NEW_SPECIES):
            print(species, NEW_SPECIES[species][0], "new atlas")
        for element, (_, out_name) in SKELETAL_MAGE_ELEMENTS.items():
            print(f"skeletalMage{element.capitalize()}", "SK", out_name, "mage atlas")
        return 0

    if args.mage:
        messages = build_skeletal_mages(args.source)
        for message in messages:
            print(message)
        print(f"built {len(messages)}/4 skeletal mage atlases")
        return 0

    if args.horror_mage is not None:
        message = build_horror_mage(args.source, args.horror_mage)
        print(message)
        return 1 if message.startswith("skip") else 0

    if args.maggot:
        messages = [build_sand_maggot(args.source), build_maggot_egg(args.source)]
        for message in messages:
            print(message)
        print(f"built {len(messages)}/2 sand maggot atlases")
        return 0

    if args.four_band is not None:
        wanted = (sorted(FOUR_BAND_SPECIES) if not args.four_band
                  else [name for name in args.four_band if name in FOUR_BAND_SPECIES])
        palette_path = args.source / "global" / "palette" / "units" / "pal.dat"
        CURRENT_PALETTE = load_units_palette(palette_path)
        failures = 0
        for species in wanted:
            message = build_four_band_species(args.source, species)
            print(message)
            if message.startswith("skip"):
                failures += 1
        print(f"built {len(wanted) - failures}/{len(wanted)} four-band atlases")
        return 1 if failures else 0

    if args.act1 is not None:
        wanted = sorted(ACT1_SPECIES) if not args.act1 else [name for name in args.act1 if name in ACT1_SPECIES]
        palette_path = args.source / "global" / "palette" / "units" / "pal.dat"
        CURRENT_PALETTE = load_units_palette(palette_path)
        failures = 0
        for species in wanted:
            message = build_act1_species(args.source, species)
            print(message)
            if message.startswith("skip"):
                failures += 1
        print(f"built {len(wanted) - failures}/{len(wanted)} Act I atlases")
        return 1 if failures else 0

    if args.act2 is not None:
        wanted = sorted(ACT2_SPECIES) if not args.act2 else [name for name in args.act2 if name in ACT2_SPECIES]
        palette_path = args.source / "global" / "palette" / "units" / "pal.dat"
        CURRENT_PALETTE = load_units_palette(palette_path)
        failures = 0
        for species in wanted:
            message = build_act2_species(args.source, species)
            print(message)
            if message.startswith("skip"):
                failures += 1
        print(f"built {len(wanted) - failures}/{len(wanted)} Act II atlases")
        return 1 if failures else 0

    if args.act3 is not None:
        wanted = sorted(ACT3_SPECIES) if not args.act3 else [name for name in args.act3 if name in ACT3_SPECIES]
        palette_path = args.source / "global" / "palette" / "units" / "pal.dat"
        CURRENT_PALETTE = load_units_palette(palette_path)
        failures = 0
        for species in wanted:
            message = build_act3_species(args.source, species)
            print(message)
            if message.startswith("skip"):
                failures += 1
        print(f"built {len(wanted) - failures}/{len(wanted)} Act III atlases")
        return 1 if failures else 0

    if args.act4 is not None:
        wanted = sorted(ACT4_SPECIES) if not args.act4 else [name for name in args.act4 if name in ACT4_SPECIES]
        palette_path = args.source / "global" / "palette" / "units" / "pal.dat"
        CURRENT_PALETTE = load_units_palette(palette_path)
        failures = 0
        for species in wanted:
            message = build_act4_species(args.source, species)
            print(message)
            if message.startswith("skip"):
                failures += 1
        print(f"built {len(wanted) - failures}/{len(wanted)} Act IV atlases")
        return 1 if failures else 0

    if args.act5 is not None:
        wanted = sorted(ACT5_SPECIES) if not args.act5 else [name for name in args.act5 if name in ACT5_SPECIES]
        palette_path = args.source / "global" / "palette" / "units" / "pal.dat"
        CURRENT_PALETTE = load_units_palette(palette_path)
        failures = 0
        for species in wanted:
            message = build_act5_species(args.source, species)
            print(message)
            if message.startswith("skip"):
                failures += 1
        print(f"built {len(wanted) - failures}/{len(wanted)} Act V atlases")
        return 1 if failures else 0

    palette_path = args.source / "global" / "palette" / "units" / "pal.dat"
    legacy_palette = dcc.load_palette(palette_path)
    CURRENT_PALETTE = legacy_palette
    if args.new:
        wanted = sorted(NEW_SPECIES) if not args.only else [name for name in args.only if name in NEW_SPECIES]
        failures = 0
        units_palette = load_units_palette(palette_path)
        for species in wanted:
            CURRENT_PALETTE = units_palette if species in BGR_FIXED_SPECIES else legacy_palette
            message = (build_composite_species(args.source, species)
                       if species in COF_SPECIES else build_new_species(args.source, species))
            print(message)
            if message.startswith("skip"):
                failures += 1
        print(f"built {len(wanted) - failures}/{len(wanted)} new atlases")
        return 1 if failures else 0
    wanted = sorted(SPECIES) if not args.only else [name for name in args.only if name in SPECIES]
    failures = 0
    units_palette = load_units_palette(palette_path)
    for species in wanted:
        CURRENT_PALETTE = units_palette if species in BGR_FIXED_SPECIES else legacy_palette
        if species == "sandMaggot":
            message = build_sand_maggot(args.source)
        elif species == "sandMaggotYoung":
            message = build_sand_maggot_young(args.source)
        elif species == "spikeFiend":
            message = build_spike_fiend(args.source)
        elif species == "skeletonWarrior":
            message = build_skeleton_warrior(args.source)
        elif species == "diablo":
            message = build_diablo(args.source)
        elif species == "baal":
            message = build_baal(args.source)
        elif species == "duriel":
            message = build_duriel(args.source)
        elif species == "mephisto":
            message = build_mephisto(args.source)
        elif species in COF_SPECIES:
            message = build_composite_rebuild(args.source, species)
        else:
            message = build_species(args.source, species)
        print(message)
        if message.startswith("skip"):
            failures += 1
    print(f"rebuilt {len(wanted) - failures}/{len(wanted)} atlases")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
