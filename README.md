# Transit Ledger

Serve this directory over HTTP. The teaching star spans a 17×17 grid. Its light is `65 − x² − y²` inside radius eight. The remaining field is dark. The disk hides grid points within radius two and moves along either of two mirrored tracks. Each button steps one integer rail tick.

Snap an actual single exposure or open the three-tick shutter. Opening captures the first tick. Two actual forward steps then add the next two readings and close the shutter. The result sums each pixel across its actual samples. Save and reopen midway to resume with the first samples preserved. North and south produce identical total light at each x. At x=0 they give total 5856 and opposite signed residual y moments of magnitude 1474. Opening at −1 gives three ticks totaling 17594 and signed moments of magnitude 4370.

The native photos and rulers are 24×18 PNG. The camera stores exact grayscale intensity in columns and rows 0–16, with an opaque dark zero for no light. The ruler uses rows 1–3 at column 11+x and rows 6–8 at column 12+y, in capture order. Teal, amber and lavender mark successive ticks. Other pixels are navy paper. The verifier reports transparent original pixels as awaiting evidence. Recorded files can also be exported as CSV or JSON. Run `node --test` for source checks.

## Dark-disk observation shift (暗盘观测班)

A second, handover-scoped bench is added on the same page (`#watch-desk`, wired by `src/watch-ui.mjs`). A watch shift accepts **exactly one duty**:

- **Photometry post (光度岗, `photometry`)** — opens at the true median x=0 and records one real one-tick short exposure. Its certified quantity is the actual total light 5856; the two mirrored tracks stay ambiguous from total light alone.
- **Orientation post (定向岗, `orientation`)** — opens the three-tick shutter at real x=−1; the opening action already captures the first tick, then two real right steps pass x=0 and x=1. Only the third real measurement composites the three true frames pixel-by-pixel and closes the shutter. The finished frame totals 17594 with decoded signed y moment +4370 for North (disk y=−2) or −4370 for South (disk y=+2).

The lane is real mount metadata (`north`/`south`), never inferred from the old total curve. `src/watch.mjs` enforces the protocol, the honest preliminary report (real tick count only; an unfinished long image is never signed), and `transit-dark-watch@1` archives that reopen by replaying the real action log and comparing every stored field (a flipped lane or altered pixel fails). A half-open shift saved at x=0 with two true samples reopens and finishes with one true step. Reversal, duty mixing, duplicate shots and bad shift numbers are refused.

### Stamped handover originals

Watch camera and ruler PNGs use the same 24×18 native layout and leave every ordinary pixel untouched. On **row 17** (outside the 17×17 star window and the ruler rows 1–3/6–8):

- column 18 holds the actual exposure sequence as a raw gray byte;
- columns 20–23 hold the four decimal digits of the new four-digit shift number (column 19 is the navy separator).

`src/receipt.mjs` provides `watchCamera`/`watchRuler`/`readFooter`; the ordinary `camera`/`ruler` exports remain completely unstamped, so old originals gain no shift marks and no pixels move.

### Independent receiver acceptance

`src/handover.mjs` decodes the receiver-uploaded PNGs (canvas `ImageData` in the page; the dependency-free `src/png.mjs` codec in Node) and independently:

- re-measures total flux and signed x/y moments from rows 0–16/columns 0–16 gray values and checks every cell against the archived accumulated pixels;
- decodes the row 1–3 axis marks (`column 11+x`, capture-order colors) and the row 6–8 track-sign marks (`column 12+y`, with a short shot marking only the first order);
- checks the row-17 shift number and exposure sequence against the reopened archive;
- computes the centroid as `decoded signed residual y moment / decoded total flux` — never from the disk's track sign or a brightness difference;
- returns `accepted` / `rejected` / `pending` / `incomplete`.

The other side's same-total image, a pixel-identical image from another shift number, a wrong-tick or misplaced ruler, and a wrong-dimension file are contradictions; transparent key cells are awaiting evidence until replaced with an opaque original.

### Real run and artifacts

```sh
node --test                 # 44 source tests (30 original + 14 watch)
npm run handover            # or: node scripts/run-handover.mjs
npm run check               # syntax-check every module and the runner
```

`node scripts/run-handover.mjs` really runs both tracks at all 21 x ticks (reproducing the previous shift's total curve point by point: 6621 at x=±10, 5856 at x=0), performs both mountings for both duties (shifts `0437`/`0438` orientation, `0441`/`0442` photometry, plus a same-value `0439` other-shift fixture), saves and reopens the `0437` half-open archive at two samples, and runs eight receiver cases including transparent-key pending and one-image replacement finalization. It writes a complete package to `handover/`:

- `previous-shift/total-curve.csv` — the old shift's only legacy (x,total_light) and `curve-check.json`;
- `shifts/<班号>-<用途>-<轨道>/` — `shift.json`, stamped `camera.png`, stamped `ruler.png`, `report.json` (0437 also has `halfopen-shift.json` and `preliminary-at-2-ticks.json`);
- `receiver-cases/` — the rejection/pending/replacement PNG fixtures;
- `acceptance-report.json`, `ACCEPTANCE.md`, `run-log.txt`, `README.md`.

The browser workbench exposes the same flow in the **Dark-disk observation shift** section: open a shift, run the real steps, export stamped PNG/CSV/JSON, reopen a watch archive, and upload/replace the camera and ruler originals separately for the acceptance decision.
