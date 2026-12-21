# Orbit 智能体工作台

Orbit 是基于 AgentScope 2.0.13 的 Windows 单人工作台，内置中文角色、任务编排、文档读取与交付功能。前端使用 React 和 TypeScript，服务端使用 FastAPI、SQLite 和 SSE。

## 启动

在 Windows 电脑安装 Python 3.12，双击「启动 Orbit.cmd」。启动器优先使用 uv，也支持 Python 自带的 venv 和 pip。首次解压运行需要联网安装依赖，前端已构建。服务仅监听 [127.0.0.1:18645](http://127.0.0.1:18645)。再次双击可打开已运行的工作台。

独立解压版首次使用时，打开「模型设置」，选择 DeepSeek，填写自己的 API Key，模型 ID 使用 `deepseek-flash`，测试连接并保存。其他服务使用 OpenAI Chat Completions 兼容接口，模型需要支持流式输出，访问 GitHub 文件时还需支持工具调用。可编辑接口地址和模型 ID。

点击「新建任务」输入目标，按 Ctrl + Enter 提交。默认由项目经理规划，再由成员依次处理。点击「自动协作」可按顺序指定 1 至 5 人。勾选「先确认计划」后，规划完毕会等待确认。最后一位成员负责交付。任务可停止和重试，点击「继续完善」可将成品带入新任务。

## 数据与能力范围

- 「分析开源项目」读取任务中第一个完整的公开 GitHub 仓库链接、README 摘录及根目录。首位执行者和研发工程师可各读取至多 3 个文件或目录，每次最多取 4500 字符。访问受 GitHub 匿名 API 配额限制。
- 每次可附加一个 5 MB 以内的 TXT、MD、CSV、XLSX、DOCX 或文字版 PDF。提取后的内容上限为 3 万字符，PDF 最多 80 页，表格最多 2500 条数据和 100 列。Excel 读取保存过的公式值。Word 和 Markdown 下载为最终成果，Excel 包括执行记录和成果中的表格。
- 任务要求、角色指令、附件文本、工作草稿和所需仓库资料会发往所选模型服务。多角色分工和工具使用会产生多次请求。「用量统计」按保留的任务记录汇总模型返回的 tokens。
- API Key 按接口地址绑定，使用 Windows DPAPI 由当前账户加密。前端仅收到已保存的地址列表。可通过「模型设置」替换或清除密钥。SQLite 还保存任务文本、角色和结果。已配置的工作区使用同级 work 文件夹中的 orbit-data，独立解压版使用项目内的 .local。请保管好数据文件。
- 当前版本提供只读仓库查询和附件处理，不执行仓库代码。服务进程退出时，运行中的任务在重启后可重试，等待确认的计划保留。

## 二次开发

- `server/engine.py` 负责模型、计划、AgentScope Agent 和只读工具注册。
- `server/documents.py` 处理导入和 Office 导出，`server/storage.py` 管理持久化。接口及任务状态管理位于 `server/app.py`。
- `web/src` 为前端源码。使用 Node.js 22.12+ 或 24，在 web 目录执行 `npm ci` 和 `npm run build`。本地开发时先启动后端，再执行 `npm run dev`。
- 在项目根目录运行 `py -3.12 launch.py --no-browser` 仅启动服务。后台进程编号记录在数据目录的 service.log 中。更改 Python 源码后，在任务管理器中按日志中的进程编号结束该工作台进程，再双击启动。
- [AgentScope 项目](https://github.com/agentscope-ai/agentscope) · [DeepSeek 模型文档](https://api-docs.deepseek.com/quick_start/pricing/)

## 视觉资产

使用内置 imagegen 生成。工作台插画位于 [orbit.png](web/src/orbit.png)，成员头像位于 [team.png](web/src/team.png)。

<details>
<summary>插画生成提示词</summary>

Create a single finished mascot illustration to embed in the header of a premium AI workbench. Wide horizontal 3:1 landscape composition, isolated on pure white. A very appealing, sculptural 3D designer toy robot astronaut flying toward the viewer and to the left, tilted in a playful wave, one little hand raised, rounded ivory spacesuit, oversize rounded rectangular glossy ink-black visor with two white pill shaped eye lights, vivid tangerine round headphone pods, short orange antenna and orange straps. It is floating on its own in space. To its right a small creamy apricot Saturn with thin bright orange ring, to its left at a distance a much smaller pale lilac moon, tiny detailed orange and black four-point star sparkles, and a single elegant thin looping dotted ink flight trail stretching across to the sides. The lively robot is central, represents 38 percent of total image width. Wide airy flatlay arrangement. Soft high-end studio lighting, fine matte textured ceramic, crisp highlights, charming and simple silhouettes readable small. No horizon, no floor, no words, no letters, no watermarks, no interface elements, no background tint, no drop shadow. All elements well inside frame.

Create a precise avatar sprite sheet for the robot's teammates in the same 3D toy rendering style as the reference. Wide 2:1 canvas pure white. Exactly 8 isolated and different cute round robot HEAD PORTRAITS, arranged in a perfectly even grid of 4 columns and 2 rows (each cell a perfect square). White space between the heads. Every head centered exactly in its equal square cell, fills about 80 percent of that cell width, at normalized x coordinates 0.125 0.375 0.625 0.875, y coordinates 0.25 and 0.75. No lines around the cells. Glossy black visor with two white LED eyes, distinctively colored smooth enamel helmet on each, friendly. First row from left to right: 1 sky-blue explorer robot with a little magnifying lens accessory above the brow, 2 jade mint-green data robot with slim green side ear pads and a single aerial tip, 3 lilac purple robot with tilted French artist beret, 4 apricot orange engineer robot in orange construction hard hat. Second row from left to right: 5 golden yellow robot with round glasses, 6 strawberry pink bot with cute cat ears, 7 dark navy robot with a headset mic, 8 white enamel robot with orange headset like the reference. Only heads. No shoulders. No background illustrations. No paths, no dotted lines, no text, no watermark, no frames, no rulers, all heads equal size. Designer toy, professional soft studio lighting, restrained and polished.

</details>
