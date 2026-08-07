# Reciter photos

Drop an image here named after the reciter's **slug**, then run:

```bash
pnpm reciters:images
```

That command matches files to reciters and fills in their `photoUrl`. Run it
with no files present and it prints the exact filename each reciter expects.

Accepted extensions: `.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`.

Examples:

```
public/reciters/mishary-alafasi.jpg
public/reciters/abdulbasit-abdulsamad.png
public/reciters/saud-al-shuraim.webp
```

Square images look best — they're rendered in a circle on the reciter grid and
detail page.

Any reciter without a file here automatically gets a generated avatar: their
initials on a colour derived from their name, so it's stable across reloads and
devices. Nothing breaks if you never add a single photo.

**Only add images you have the right to use.** These are photographs of real
people; the app ships with none for that reason.
