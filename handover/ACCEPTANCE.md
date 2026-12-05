# 暗盘观测班 · 真实交接运行报告

生成时间：2026-12-05T13:58:05.098Z　Node v22.23.4

## 1. 前班总光曲线

- 旧班只留下 `previous-shift/total-curve.csv`（列仅 `x,total_light`，x=−10…10）。
- 两根实体轨（North y=−2、South y=+2）在每个真实 x 都由 `src/star.mjs` 的 `expose()` 实跑，21 点总光逐点一致。
- 无遮端点 x=±10 总光 **6621**；真实中位 x=0 总光 **5856**。
- 曲线无符号、无镜名，接班不能从曲线选出 North 或 South。

## 2. 真实装片与用途（一班一用途）

| 班号 | 用途 | 装片 | 真实协议 | 实测总光 | 有号 y 一阶矩 | 由残光矩/光度算得质心 | 验收 |
|---|---|---|---|---:|---:|---:|---|
| 0437 | 定向岗 | North y=−2 | x=−1 开闸即采第1格，再过 x=0、x=1 共三真帧逐像相加 | 17594 | +4370 | 0.248380 | accepted |
| 0438 | 定向岗 | South y=+2 | 同上镜像 | 17594 | −4370 | -0.248380 | accepted |
| 0441 | 光度岗 | North y=−2 | 真实中位 x=0 短拍一格 | 5856 | +1474 | 0.251708 | accepted |
| 0442 | 光度岗 | South y=+2 | 真实中位 x=0 短拍一格 | 5856 | −1474 | -0.251708 | accepted |

质心一律用**从上传 PNG 解码出的实际残光 y 一阶矩除以实际总光**得到；不把盘的轨道符号（±2）或亮度绝对差写成质心。

## 3. 半开重返

- 0437 在 x=0 攒满两真样时保存 `handover/shifts/0437-orientation-north/halfopen-shift.json` 与 `preliminary-at-2-ticks.json`（已采 2/3，未签长图）。
- 从磁盘重开档案（只重放真实动作日志并逐字段比对），保留两真样；续**一步真实向右**到 x=1，第三帧加入后才合成、关闸、定案。
- 中途反向被拒；把半开档案的 lane 改成 south 后重放因像素/轴位不一致被拒，不能借预演或上一班补报。

## 4. 接收方上传/替换与退件

所有 PNG 均为本脚本用内置 PNG 编码器写出的真实 24×18 文件，验收时从磁盘读回、独立解码。两张原件都在第 17 行末四列盖四位班号、(17,18) 放实际曝光序；印章不占第 0–16 行/列的普通原像像素。

| 用例 | 投递内容 | 期望 | 实际 |
|---|---|---|---|
| case-01 | Other-side same-total image (17594, moment -4370) is returned | rejected | **rejected** ✅ |
| case-02 | Same-value image from another shift number 0439 is returned | rejected | **rejected** ✅ |
| case-03 | Wrong-tick actual ruler (third mark at column 13) is returned | rejected | **rejected** ✅ |
| case-04 | Misplaced track-sign ruler (column 14 instead of 10) is returned | rejected | **rejected** ✅ |
| case-05 | Transparent key camera pixel is held as awaiting evidence | pending | **pending** ✅ |
| case-06 | One camera-image replacement with the opaque true original finalizes the package | accepted | **accepted** ✅ |
| case-07 | Transparent key ruler mark is held pending and the true ruler re-verifies | pending | **pending** ✅ |
| case-08 | A non-native 23×18 upload is rejected | rejected | **rejected** ✅ |

透明关键像元（case-05/07）判为 `pending`（待补原件）；case-06 用一张完整不透明真相机图替换后，0437 包立即 `accepted`，完成“一张图替换定案”。

## 5. 检查总账

- 检查项 29，通过 29，失败 0。
- 机器可读明细：`acceptance-report.json`；运行日志：`run-log.txt`。
- 复测：`node --test` 运行全部源码测试；`node scripts/run-handover.mjs` 重跑本交接演练。
