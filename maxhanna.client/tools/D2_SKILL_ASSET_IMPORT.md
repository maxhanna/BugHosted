# Importing original D2 skill missile art

The named D2R extraction is `~/Desktop/d2/d2r extract/data`; it exposes original filenames such as `global/missiles/expansion/arcticblastice.dcc`. The older `~/Desktop/d2/Work` tree is MPQ-flattened: thousands of DCCs have opaque `File########.xxx` names, and its `(listfile)` is only a partial index that does not map these missile files to names. There are many DCCs with the same direction/frame layout, so a header match narrows candidates but does not prove an identity. Do not label an asset as a confirmed skill solely from its filename, header, or color tint.

## Verify the source first

1. Read `File00009882.xxx`, the extracted tab-separated `Missiles.txt`, and find the skill's missile row. `CelFile`, `AnimLen`, `AnimSpeed`, and `NumDirections` identify the intended art and animation layout. For example, Fire Arrow's row says `CelFile=FireArrow`, `AnimLen=8`, and `NumDirections=32`.
2. Prefer a named DCC from the D2R extraction when one exists. `Missiles.txt` gives `CelFile`, `AnimLen`, `AnimSpeed`, and `NumDirections`; for Arctic Blast the named sources are `data/global/missiles/expansion/arcticblastice.dcc` and `arcticblastice_2.dcc` (16 directions x 16 frames). If only opaque `File########.xxx` files are available, decode candidates and record the result as a best match rather than a proven identity.
3. Decode a candidate to a temporary directory with the local converter at `Work/maxhanna.client/dcc-converter-bin/dcc-convert.exe`. Pass an input path ending in the logical `.dcc` name so the DCC decoder emits named frame files; never modify the supplied extraction. Review multiple frames and directions (and use the correct D2 palette when available) before promoting a candidate. The DCC decoder's grayscale output can be tinted from the missile table's Red/Green/Blue values, but this is not a substitute for validating the source art.

## Import a matched missile candidate

- Add a runtime asset ID -> DCC name to `SKILL_ANIMATIONS` and tint to `MISSILE_TINTS` in `tools/import_d2_skill_visuals.py`.
- When its source is opaque-numbered rather than named, add an exact, verified logical DCC name -> filename entry in `EXTRACTED_SOURCE_FILES`.
- Add the ID, frame duration, and frame count in `MISSILE_FRAME_DURATIONS_MS` and `MISSILE_FRAME_COUNTS` in `d2survivors.component.ts`; map only the skill(s) that actually use that missile in `SKILL_MISSILE_OVERLAYS`.
- Run `python tools/import_d2_skill_visuals.py --only <asset-id>` from `maxhanna.client` for a single source. The importer stores output in `src/assets/d2survivors/missiles/<asset-id>/` and records its source in `manifest.json`. Without `--only`, the script imports all configured DCCs, so those should all be confirmed and available first.
- Confirm the number and dimensions of generated frames against the manifest, then run the focused build and `git diff --check`. Remove any temporary contact sheets from the extraction/workspace after review; keep only runtime assets and this reference note.

## Imported candidate and known limitations

| Skill | Missile table CelFile | Work file | Layout | Runtime ID | Confidence |
|---|---|---|---|---|---|
| Arctic Blast | `expansion\ArcticBlastIce` / `ArcticBlastIce_2` | `data/global/missiles/expansion/arcticblastice.dcc` / `arcticblastice_2.dcc` | 16 directions x 16 frames | `d2-arcticblastice` / `d2-arcticblastice_2` | Original named D2R DCCs. The units palette is BGR; the final transparent timing cel is trimmed. Both skill variants are imported. |
| Fire Arrow | `FireArrow` | `File00005601.xxx` | 32 directions x 8 frames | `d2-fire-arrow` | Best-match candidate: table layout plus arrow-like rendered cels; not uniquely proven by header. DCC animates a small flame/arrowhead, so the runtime adds a small shaft to complete the projectile. |

The D2R extract provides named missile files under `data/global/missiles`; both Arctic Blast variants are imported directly from those files. Opaque-file candidates remain best matches for skills without a named source. Do not assume every existing runtime missile sheet maps to the exact `CelFile` in `Missiles.txt`; continue to search and verify, and document unresolved skills rather than substituting unrelated art.

## Bolts that have no cel: Miasma Bolt

`Missiles.txt` gives the Warlock's `miasmabolt` a `CelFile` of `HolyBoltMissile`,
but that is a stand-in: Resurrected draws the bolt from
`hd/missiles/miasma_bolt_missile.json`, which names a particle system
(`hd/vfx/particles/missiles/chaos_miasma/vfx_chaos_miasma_bolt_missile.particles`)
and no DCC, so there is no cel animation to import. Borrowing another skill's
missile is what made it read as a poison skull.

`python tools/import_d2r_miasma_bolt.py` bakes the strip from the textures that
particle system is built from - the smoke mask that shapes the cloud, the smokey
and goopy noise that churns it, the glow card and glow dot for its core and
sparks, and `T_FX_gradientMap_ChaosMissile_01`, the ramp the bolt is coloured by.
It writes `missiles/d2-miasmabolt/` (12 frames of 88px, 60 ms each), records the
texture set in `manifest.json`, and refreshes the shared frame-count table. This
is a bake from the original effect's own inputs, not a cel import: record it as
such if the results are ever audited.

The cloud the bolt leaves behind has its own particle system:
`vfx_chaos_miasma_bolt_cloud.particles`. It builds the cloud from the puffy
smoke mask, the cloud, smokey and goopy noise, the concentration core, the plasma
ropes and the same ChaosMissile gradient. `python tools/import_d2r_miasma_cloud.py`
bakes those into `missiles/d2-miasma-cloud/` (12 frames of 128px, 60 ms each),
the violet cloud the skill now leaves. It replaces the grey `mist` cel that was
only a stand-in.

## Elemental missiles: the D1 import mistake

`Data/Global/Missiles` in the local game data is a *mod* overlay, not the base
D2 missile folder. Its `Missiles.txt` fragment adds the D1 entries as ids 684+
and its DCCs are `D1FireBolt`, `D1FireBall`, `D1Lightning`, `D1Inferno` and
`D1MagmaBallTravel` — converted Diablo 1 sprites. Importing from that folder is
what made the fire and lightning skills look like Diablo 1 missiles, because
`SKILL_MISSILE_OVERLAYS` sends most classes' projectile skills to those five
ids.

The base D2 missile art in `d2data`/`d2exp` is only reachable as opaque
`File########.xxx` DCCs, and the extraction keeps no name index: the block order
is not the archive's directory order either (checked by aligning the
`Missiles.txt` CelFile layouts against the extracted sequence), so a DCC cannot
be tied back to a named `CelFile`. Do not claim a name match for unnamed DCCs.

What *is* addressable D2 art is `Desktop/d2/missile_overlays`, the numbered
missile/effect animation folders that the runtime's numeric missile ids already
come from. `tools/import_d2_missile_overlays.py --ids <a,b,c>` imports one folder
per id under `src/assets/d2survivors/missiles/<id>/` and records it in
`manifest.json`. Frames are downscaled to 160px on the long edge because the
renderer draws a missile at roughly 28 CSS px; the source cels are up to 900px
wide and cost megabytes each. Keep the source BMP matte as alpha (the importer
converts luminance to alpha and recentres frames) so the additive glow of these
cels stays soft; keying them like opaque sprites leaves a dark halo.

## Which overlay is which

The overlay folders are not named, so the mapping was made by rendering the whole
catalogue and reading what each animation shows. The current assignment:

| Element | Overlay ids | Used for |
|---|---|---|
| Arrow | `d2-fire-arrow`, `5`, `131` | Fire Arrow (dedicated sheet), Magic Arrow (`5`, blue bolt), Multiple/Guided Shot and Strafe (`131`, white comet) |
| Fire | `18` `31` `35` `41` `47` `48` `55` `74` `76` `84` `90` | Fire Bolt/Fire Ball/Inferno/Wake skills/Fire Wall/Blaze/Meteor/Hydra/Firestorm/Fissure/Volcano/Molten Boulder/Armageddon |
| Cold | `24` `51` `58` `85` `91` `93` `106` `137`, `d2-arctic-blast` | Ice/Cold/Freezing Arrow and Ice Bolt (`91`), Glacial Spike and Blades of Ice (`93`), Frozen Orb (`137`), Blizzard (`106`), Frost Nova (`51`), armours (`24`, `58`), Hurricane/Tornado/Twister (`85`), Arctic Blast (dedicated sheet) |
| Lightning | `43` `52` `113` `134`, `61` | Lightning/Chain Lightning/Thunder Storm/Lightning Fury (`43`), Charged Bolt/Nova/Static Field/Charged Bolt Sentry (`52`), Lightning and Death Sentry/Claws of Thunder (`134`), Energy Shield (`113`), Teleport/Telekinesis (`61`) |
| Poison and bone | `59` `65` `82` `88` `100` `108` `133` `135` `136` `139` `146` `147` `149` | Poison Javelin (`65`), Poison Nova (`139`), Poison Dagger/Venom (`147`), Cobra Strike/Poison Explosion cast (`146`), Poison Explosion burst (`d2-poisonsparks`), Phoenix Strike/Rabies (`149`), creeper cast (`59`), Bone Spear (`135`), Bone Spirit (`136`), Teeth (`133`), Bone Armor/Wall/Prison (`100`), Corpse Explosion (`108`), Life Tap (`88`) |
| Holy | `42` `72` `99` `110` `116` | Holy Bolt (`116`), Blessed Hammer (`110`), Holy Shield (`42`), auras (`72`) |
| Blade and melee | `68` `96` `97` `110` | Blade Sentinel/Fury/Shield and the claw skills (`110`), melee strikes (`96`), warcries and leaps (`97`), wereforms (`68`) |
| Curses | `88` `127` | Necromancer curses (`127`), Life Tap (`88`) |

`MISSILE_ELEMENTS` in `d2survivors.component.ts` records the damage kind of each
art id so art and gameplay stay independent. `MISSILE_FRAME_COUNTS` and
`MISSILE_FRAME_DURATIONS_MS` are generated from `manifest.json`; regenerate them
after importing (or pruning) ids, and keep every id that any table references.

## Summon art

The summons no longer use procedural silhouettes. `SUMMON_SPECIES` maps each
summon skill to a monster sheet, and `drawSummon` renders that species with the
same direction/frame logic as enemies:

| Summon | Art |
|---|---|
| Raven, Poison Creeper, Carrion Vine, Solar Creeper | `models/druid/animations/raven.png` and `poison-creeper.png` (the three vines are one model recoloured, as in D2). The vine sheet is eight facing rows of the `vines.dcc` sprawl in columns 0-7 and of the vine beast's `pod_attack_1.dcc` raising strike in columns 8-11, so an attacking vine rears up and lashes instead of curling in place; `tools/import_d2_creeper_atlas.py` builds it |
| Raise Skeleton, Skeletal Mage | `enemies/animated/skeleton-warrior.png`, built from the original Diablo II skeleton rip in `review/z-Skelet.jpg`; the mage is the same bones lit blue. (The game's `skeleton` sheet is a 16-frame skeleton *archer* strip, so it is not used for summons.) |
| Revive | the replicated monster's own sheet, i.e. `goatman` |
| Clay/Blood/Iron/Fire Golem | `enemies/animated/golem.png`: the hulking weaponless Diablo II golem body from the LoD monster group `d2exp/File00007956`..`965`, recoloured per golem |
| Spirit/Dire Wolf, Grizzly | `wendigo` sheet, scaled up per summon |
| Oak Sage, Heart of Wolverine, Spirit of Barbs | `council`, `blunderbore`, `boneFetish` sheets |
| Valkyrie, Decoy | `sandRaider` sheet |
| Shadow Warrior, Shadow Master | `nihlathak` sheet |

Known limitation: no wolf, bear, sage, vine, golem or shadow DCC survives the
extraction with a name (see above), and `enemies/willowisp.png`, `wraith.png` and
`vulture-demon.png` are broken rips of an unrelated glyph atlas, so the closest
intact monster sheet stands in for each minion. Replacing them needs named summon
DCCs imported through `tools/import_d2_skill_visuals.py`.

The skeleton and the golems are the exceptions. Their atlases come from unnamed
Diablo II art that was identified visually: the skeleton rip in
`review/z-Skelet.jpg` (8 directions, 16 walk and 10 attack frames) and the LoD
monster group `d2exp/File00007956`..`File00007965` (8 directions, decoded with the
DCC converter). Rebuild both with
`python tools/import_d2_summon_animations.py`.
