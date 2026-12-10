# Pitch Map

A practice tool for singing. Import a song and its lyrics, and Pitch Map shows the melody as dots under each syllable, with space for your own marks (H/L/P/S/F), notes, pronunciation spellings and corrections. Sing along with the mic to see whether you are on pitch, and loop a phrase until you nail it.

- Runs entirely in Chrome. Songs, notes and recordings save only to a folder you choose on your own computer (for example in iCloud Drive). Nothing is uploaded.
- Vocal removal uses the HTDemucs model (Meta AI, MIT license) through [demucs-web](https://github.com/timcsy/demucs-web) and [onnxruntime-web](https://github.com/microsoft/onnxruntime). The model downloads once from Hugging Face.
