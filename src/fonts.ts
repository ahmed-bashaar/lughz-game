// Arabic: Reem Kufi headings, Kufam text. English: Cinzel headings, EB Garamond text.
// The Arabic files carry a few Latin letters, so they are limited to Arabic code points here;
// everything else falls through to the serifs in the CSS font stacks.
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/eb-garamond/latin-400.css';
import '@fontsource/eb-garamond/latin-700.css';
import reem700 from '@fontsource/reem-kufi/files/reem-kufi-arabic-700-normal.woff2?url';
import kufam400 from '@fontsource/kufam/files/kufam-arabic-400-normal.woff2?url';
import kufam700 from '@fontsource/kufam/files/kufam-arabic-700-normal.woff2?url';

const ARABIC = 'U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200F, U+FB50-FDFF, U+FE70-FEFF';
for (const [family, weight, url] of [['Reem Kufi', '700', reem700], ['Kufam', '400', kufam400], ['Kufam', '700', kufam700]])
  document.fonts.add(new FontFace(family, `url(${url}) format('woff2')`, { weight, unicodeRange: ARABIC, display: 'swap' }));
