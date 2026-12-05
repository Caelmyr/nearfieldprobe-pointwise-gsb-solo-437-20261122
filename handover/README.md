# Transit Ledger 暗盘观测班交接包

本目录由 `node scripts/run-handover.mjs` 真实生成，可随时删除后重跑。

- `previous-shift/total-curve.csv` — 前班留下的完整总光曲线（仅 x 与总光，21 点）。
- `previous-shift/curve-check.json` — 两根轨在每个真实 x 的实跑核对。
- `shifts/<班号>-<用途>-<轨道>/` — 班档 `shift.json`、带班号 `camera.png`、独立 `ruler.png`、`report.json`；0437 另含半开档案与两真样初步报告。
- `receiver-cases/` — 接收方退件/待补/替换用的真实 PNG 用例。
- `acceptance-report.json` — 全部检查与验收明细。
- `ACCEPTANCE.md` — 中文交接报告；`run-log.txt` — 本次运行日志。

原生照片与标尺均为 24×18 PNG：星相机第 0–16 行/列逐灰值、真黑为完整不透明 0；标尺第 1–3 行列 11+x 按拍次标轴位，第 6–8 行列 12+y 记轨符号，短拍只标第一次；两张图第 17 行末四列为班号、(17,18) 为实际曝光序。
