# Mind Map Workbench

一个本地运行的专业增强版思维导图网页应用，支持新建、打开、保存、另存为、节点编辑、拖拽、缩放平移、撤销重做、搜索、折叠、主题、备注、标签和 PNG 导出。

## 启动

```bash
npm install
npm run dev
```

浏览器打开终端输出的本地地址，通常是 `http://127.0.0.1:5173`。

## 构建

```bash
npm run build
```

## 文档格式

文档保存为 JSON，建议文件名使用 `.mindmap.json` 结尾。应用会保留 `version` 字段，方便后续升级数据格式。

## 快捷键

- `Ctrl+N` 新建
- `Ctrl+O` 打开
- `Ctrl+S` 保存
- `Ctrl+Shift+S` 另存为
- `Ctrl+Z` 撤销
- `Ctrl+Y` 或 `Ctrl+Shift+Z` 重做
- `Tab` 新增子节点
- `Enter` 新增同级节点
- `Delete` 删除节点
- `/` 聚焦搜索
