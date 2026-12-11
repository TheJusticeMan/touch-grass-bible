# Strong's definitions data

`strongs-definitions.json` is generated from CrossWire SWORD's `StrongsHebrew` and `StrongsGreek` modules. CrossWire lists both modules as public domain and describes their entries as dictionary material from James Strong's 1890 _Exhaustive Concordance_.

Sources:

- https://www.crosswire.org/sword/modules/ModInfo.jsp?modName=StrongsHebrew
- https://www.crosswire.org/sword/modules/ModInfo.jsp?modName=StrongsGreek

To regenerate, install SWORD's `diatheke` and `mod2imp` utilities and the two dictionary modules. On Debian/Ubuntu these are provided by `diatheke`, `libsword-utils`, `sword-dict-strongs-greek`, and `sword-dict-strongs-hebrew`. Then run:

```sh
node scripts/data/import-strongs-definitions.mjs
```

The generator keeps one record per Strong's code and exports the lemma, transliteration, pronunciation, and plain-text definition. The app copies this offline asset to `dist/assets/strongs-definitions.json` during data asset preparation.
