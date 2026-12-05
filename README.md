# Transit Ledger

Serve this directory over HTTP. The teaching star spans a 17×17 grid. Its light is `65 − x² − y²` inside radius eight. The remaining field is dark. The disk hides grid points within radius two and moves along either of two mirrored tracks. Each button steps one integer rail tick.

Snap an actual single exposure or open the three-tick shutter. Opening captures the first tick. Two actual forward steps then add the next two readings and close the shutter. The result sums each pixel across its actual samples. Save and reopen midway to resume with the first samples preserved. North and south produce identical total light at each x. At x=0 they give total 5856 and opposite signed residual y moments of magnitude 1474. Opening at −1 gives three ticks totaling 17594 and signed moments of magnitude 4370.

The native photos and rulers are 24×18 PNG. The camera stores exact grayscale intensity in columns and rows 0–16, with an opaque dark zero for no light. The ruler uses rows 1–3 at column 11+x and rows 6–8 at column 12+y, in capture order. Teal, amber and lavender mark successive ticks. Other pixels are navy paper. The verifier reports transparent original pixels as awaiting evidence. Recorded files can also be exported as CSV or JSON. Run `node --test` for source checks.
