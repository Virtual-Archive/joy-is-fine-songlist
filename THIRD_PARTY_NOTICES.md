# Third-party notices

This site is an independent static implementation. It does not include source
code or visual assets from the projects below; they were reviewed as feature
and layout references.

## Akegarasu/vup-song-list

- Source: https://github.com/Akegarasu/vup-song-list
- Reviewed commit: `3f74eb7b8ff78e2f1576571b811675450d7df165` (2022-08-15)
- Retrieved: 2026-12-01
- License: MIT
- Copyright (c) 2022 Akegarasu
- Scope of use: reviewed the song-list layout, filtering/search interaction,
  CSV/JSON maintenance approach, and static-export documentation. The
  implementation in this repository was written independently; no upstream
  code, images, cursors, fonts, or other assets are included.
- Upstream visual assets (banner, background, self-introduction image, cursors,
  platform icons) were not copied because their redistribution terms could not
  be confirmed.

### MIT License (upstream)

```text
MIT License

Copyright (c) 2022 Akegarasu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## alan314m/song-list-of-nanakaie

- Source: https://github.com/alan314m/song-list-of-nanakaie
- License: MIT, Copyright (c) 2022 alan314m
- Status: reviewed as a fallback template, **not used**. Its Next.js/PWA stack
  and bundled streamer-specific assets were not suitable for this project.

## Runtime dependencies

This site has no third-party runtime dependencies. It uses only HTML, CSS,
vanilla JavaScript, and locally hosted data.

## Frontend runtime dependencies

The public website has no third-party frontend runtime dependencies. It uses
only HTML, CSS, vanilla JavaScript, and locally hosted data.

## Worker dependencies

### jose 6.2.19

- Source: https://github.com/panva/jose
- License: MIT
- Copyright (c) 2018 Filip Skokan
- Scope: bundled into the Cloudflare Worker for JWT signing and verification.

```text
The MIT License (MIT)

Copyright (c) 2018 Filip Skokan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### wrangler 4.170.0

- Source: https://github.com/cloudflare/workers-sdk
- License: MIT OR Apache-2.0
- Scope: local development and deployment tooling only; not bundled into the
  deployed Worker or frontend.
