import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

type ThemeName = "calm" | "forest" | "sunset" | "ink";

type MindNode = {
  id: string;
  text: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  color: string;
  tags: string[];
  notes: string;
  collapsed: boolean;
  children: MindNode[];
};

type GuideLine = {
  id: string;
  fromId: string;
  toId: string;
};

type LegacyMindDocument = {
  version: 1;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  theme?: ThemeName;
  root?: MindNode;
  roots?: MindNode[];
  guideLines?: GuideLine[];
};

type MindDocument = {
  version: 1;
  title: string;
  createdAt: string;
  updatedAt: string;
  theme: ThemeName;
  roots: MindNode[];
  guideLines: GuideLine[];
};

type Viewport = {
  x: number;
  y: number;
  scale: number;
};

type NodePosition = {
  x: number;
  y: number;
};

type NodeDimensions = {
  width: number;
  height: number;
};

type SelectionBox = {
  start: NodePosition;
  current: NodePosition;
};

type AppState = {
  document: MindDocument;
  selectedNodeId: string;
  selectedNodeIds: string[];
  viewport: Viewport;
  past: MindDocument[];
  future: MindDocument[];
  dirty: boolean;
  fileName: string;
};

type FileHandle = {
  createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
  getFile?: () => Promise<File>;
  name?: string;
};

type Action =
  | { type: "new_document" }
  | { type: "load_document"; document: MindDocument; fileName: string }
  | { type: "mark_saved"; fileName?: string }
  | { type: "select_node"; nodeId: string }
  | { type: "select_nodes"; nodeIds: string[] }
  | { type: "set_title"; title: string }
  | { type: "set_theme"; theme: ThemeName }
  | { type: "add_root" }
  | { type: "add_child"; parentId: string }
  | { type: "add_sibling"; nodeId: string }
  | { type: "delete_nodes"; nodeIds: string[] }
  | { type: "add_guide_line"; fromId: string; toId: string }
  | { type: "delete_guide_lines_for_node"; nodeId: string }
  | { type: "create_summary"; sourceIds: string[] }
  | { type: "update_node"; nodeId: string; patch: Partial<Omit<MindNode, "id" | "children">> }
  | { type: "move_nodes"; positions: Record<string, NodePosition>; trackHistory?: boolean }
  | { type: "resize_node"; nodeId: string; width: number; height: number; trackHistory?: boolean }
  | { type: "commit_geometry"; before: MindDocument }
  | { type: "toggle_collapse"; nodeId: string }
  | { type: "auto_layout" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "set_viewport"; viewport: Viewport };

const NODE_WIDTH = 180;
const NODE_HEIGHT = 84;
const MIN_NODE_WIDTH = 140;
const MAX_NODE_WIDTH = 620;
const MIN_NODE_HEIGHT = 72;
const MAX_NODE_HEIGHT = 380;
const ROOT_GAP = 220;
const colorChoices = ["#2563eb", "#0891b2", "#16a34a", "#ca8a04", "#dc2626", "#9333ea", "#475569"];

const themes: Record<ThemeName, { label: string; accent: string; background: string; grid: string }> = {
  calm: { label: "静蓝", accent: "#2563eb", background: "#f7fafc", grid: "#dbe7f3" },
  forest: { label: "森绿", accent: "#16834a", background: "#f6fbf7", grid: "#d8eadc" },
  sunset: { label: "暖橙", accent: "#c2410c", background: "#fff8f1", grid: "#efd9c3" },
  ink: { label: "墨色", accent: "#334155", background: "#f8fafc", grid: "#d8dee8" },
};

function createId() {
  return crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function getNodeWidth(node: MindNode) {
  return clamp(node.width || NODE_WIDTH, MIN_NODE_WIDTH, MAX_NODE_WIDTH);
}

function getNodeHeight(node: MindNode) {
  return clamp(node.height || NODE_HEIGHT, MIN_NODE_HEIGHT, MAX_NODE_HEIGHT);
}

function getNodeBounds(node: MindNode) {
  const width = getNodeWidth(node);
  const height = getNodeHeight(node);
  return {
    left: node.x - width / 2,
    right: node.x + width / 2,
    top: node.y - height / 2,
    bottom: node.y + height / 2,
    width,
    height,
  };
}

function normalizeNode(node: MindNode): MindNode {
  return {
    ...node,
    width: getNodeWidth(node),
    height: getNodeHeight(node),
    tags: Array.isArray(node.tags) ? node.tags : [],
    notes: node.notes || "",
    collapsed: Boolean(node.collapsed),
    children: Array.isArray(node.children) ? node.children.map(normalizeNode) : [],
  };
}

function createNode(text: string, x: number, y: number, color = "#2563eb"): MindNode {
  return {
    id: createId(),
    text,
    x,
    y,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    color,
    tags: [],
    notes: "",
    collapsed: false,
    children: [],
  };
}

function createStarterRoot(): MindNode {
  const root = createNode("中心主题", 0, 0);
  root.width = 220;
  root.children = [createNode("分支想法", 300, -120, "#0891b2"), createNode("待办计划", 300, 120, "#16a34a")];
  return root;
}

function createDocument(): MindDocument {
  return {
    version: 1,
    title: "未命名思维导图",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    theme: "calm",
    roots: [createStarterRoot()],
    guideLines: [],
  };
}

function touch(document: MindDocument): MindDocument {
  return { ...document, updatedAt: new Date().toISOString() };
}

function cloneDocument(document: MindDocument): MindDocument {
  return JSON.parse(JSON.stringify(document)) as MindDocument;
}

function findNodeInTree(node: MindNode, nodeId: string): MindNode | null {
  if (node.id === nodeId) return node;
  for (const child of node.children) {
    const found = findNodeInTree(child, nodeId);
    if (found) return found;
  }
  return null;
}

function findNode(roots: MindNode[], nodeId: string): MindNode | null {
  for (const root of roots) {
    const found = findNodeInTree(root, nodeId);
    if (found) return found;
  }
  return null;
}

function nodeExists(roots: MindNode[], nodeId: string) {
  return Boolean(findNode(roots, nodeId));
}

function isRootNode(roots: MindNode[], nodeId: string) {
  return roots.some((root) => root.id === nodeId);
}

function updateNodeTree(node: MindNode, nodeId: string, updater: (node: MindNode) => MindNode): MindNode {
  if (node.id === nodeId) return updater(node);
  return { ...node, children: node.children.map((child) => updateNodeTree(child, nodeId, updater)) };
}

function updateRoots(roots: MindNode[], nodeId: string, updater: (node: MindNode) => MindNode) {
  return roots.map((root) => updateNodeTree(root, nodeId, updater));
}

function updateNodesByPosition(node: MindNode, positions: Record<string, NodePosition>): MindNode {
  const position = positions[node.id];
  const children = node.children.map((child) => updateNodesByPosition(child, positions));
  return position ? { ...node, ...position, children } : { ...node, children };
}

function removeNodesFromTree(node: MindNode, nodeIds: Set<string>): MindNode {
  return {
    ...node,
    children: node.children.filter((child) => !nodeIds.has(child.id)).map((child) => removeNodesFromTree(child, nodeIds)),
  };
}

function addSiblingInTree(node: MindNode, nodeId: string, sibling: MindNode): MindNode {
  const index = node.children.findIndex((child) => child.id === nodeId);
  if (index >= 0) {
    const children = [...node.children];
    children.splice(index + 1, 0, sibling);
    return { ...node, children };
  }
  return { ...node, children: node.children.map((child) => addSiblingInTree(child, nodeId, sibling)) };
}

function nextRootPosition(roots: MindNode[]) {
  const allNodes = flattenVisible(roots);
  const maxY = allNodes.length ? Math.max(...allNodes.map((node) => getNodeBounds(node).bottom)) : 0;
  return { x: 0, y: maxY + ROOT_GAP };
}

function layoutTree(node: MindNode, depth = 0, cursor = { y: 0 }): MindNode {
  const width = getNodeWidth(node);
  const height = getNodeHeight(node);
  const x = depth * 300;
  if (node.collapsed || node.children.length === 0) {
    const laid = { ...node, width, height, x, y: cursor.y };
    cursor.y += Math.max(120, height + 46);
    return laid;
  }

  const start = cursor.y;
  const children = node.children.map((child) => layoutTree(child, depth + 1, cursor));
  const end = cursor.y - Math.max(120, getNodeHeight(children.at(-1) || node) + 46);
  return { ...node, width, height, x, y: (start + end) / 2, children };
}

function layoutRoots(roots: MindNode[]) {
  const cursor = { y: 0 };
  return roots.map((root) => {
    const laid = layoutTree(root, 0, cursor);
    cursor.y += ROOT_GAP;
    return laid;
  });
}

function flattenTree(node: MindNode, parentId?: string, nodes: Array<MindNode & { parentId?: string }> = []) {
  nodes.push({ ...node, parentId });
  if (!node.collapsed) {
    node.children.forEach((child) => flattenTree(child, node.id, nodes));
  }
  return nodes;
}

function flattenVisible(roots: MindNode[]) {
  return roots.flatMap((root) => flattenTree(root));
}

function flattenAllTree(node: MindNode, parentId?: string, nodes: Array<MindNode & { parentId?: string }> = []) {
  nodes.push({ ...node, parentId });
  node.children.forEach((child) => flattenAllTree(child, node.id, nodes));
  return nodes;
}

function flattenAll(roots: MindNode[]) {
  return roots.flatMap((root) => flattenAllTree(root));
}

function collectTreeLinks(node: MindNode, links: Array<{ from: MindNode; to: MindNode }> = []) {
  if (!node.collapsed) {
    node.children.forEach((child) => {
      links.push({ from: node, to: child });
      collectTreeLinks(child, links);
    });
  }
  return links;
}

function collectLinks(roots: MindNode[]) {
  return roots.flatMap((root) => collectTreeLinks(root));
}

function getGuideLinePath(fromNode: MindNode, toNode: MindNode) {
  const from = getNodeBounds(fromNode);
  const to = getNodeBounds(toNode);
  const targetIsRight = toNode.x >= fromNode.x;
  const startX = targetIsRight ? from.right : from.left;
  const endX = targetIsRight ? to.left : to.right;
  const startY = fromNode.y;
  const endY = toNode.y;
  const bend = Math.max(80, Math.abs(endX - startX) * 0.45);
  const controlOffset = targetIsRight ? bend : -bend;
  return `M ${startX} ${startY} C ${startX + controlOffset} ${startY}, ${endX - controlOffset} ${endY}, ${endX} ${endY}`;
}

function normalizeDocument(value: unknown): MindDocument {
  const parsed = value as LegacyMindDocument;
  const roots = parsed.roots?.length ? parsed.roots : parsed.root ? [parsed.root] : [];
  if (!parsed || parsed.version !== 1 || roots.length === 0) {
    throw new Error("不是有效的思维导图文档。");
  }
  return {
    version: 1,
    title: parsed.title || "未命名思维导图",
    createdAt: parsed.createdAt || new Date().toISOString(),
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    theme: parsed.theme && themes[parsed.theme] ? parsed.theme : "calm",
    roots: roots.map(normalizeNode),
    guideLines: Array.isArray(parsed.guideLines)
      ? parsed.guideLines.filter((line) => line?.id && nodeExists(roots, line.fromId) && nodeExists(roots, line.toId) && line.fromId !== line.toId)
      : [],
  };
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number) {
  const source = (text || "未命名节点").trim() || "未命名节点";
  const lines: string[] = [];
  let current = "";

  for (const char of source) {
    if (char === "\n") {
      lines.push(current);
      current = "";
    } else if (current.length >= maxCharsPerLine) {
      lines.push(current);
      current = char;
    } else {
      current += char;
    }

    if (lines.length >= maxLines) break;
  }

  if (lines.length < maxLines && current) {
    lines.push(current);
  }

  const visibleLength = lines.join("").replace(/\.\.\.$/, "").length;
  if (source.replace(/\n/g, "").length > visibleLength && lines.length) {
    lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, Math.max(1, maxCharsPerLine - 1))}...`;
  }

  return lines.slice(0, maxLines);
}

function normalizeBox(box: SelectionBox) {
  return {
    minX: Math.min(box.start.x, box.current.x),
    maxX: Math.max(box.start.x, box.current.x),
    minY: Math.min(box.start.y, box.current.y),
    maxY: Math.max(box.start.y, box.current.y),
  };
}

function nodeIntersectsBox(node: MindNode, box: ReturnType<typeof normalizeBox>) {
  const { left, right, top, bottom } = getNodeBounds(node);
  return right >= box.minX && left <= box.maxX && bottom >= box.minY && top <= box.maxY;
}

function pushHistory(state: AppState, nextDocument: MindDocument, selectedNodeId = state.selectedNodeId): AppState {
  return {
    ...state,
    document: touch(nextDocument),
    selectedNodeId,
    selectedNodeIds: [selectedNodeId],
    past: [...state.past.slice(-80), cloneDocument(state.document)],
    future: [],
    dirty: true,
  };
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "new_document": {
      const document = createDocument();
      return {
        ...state,
        document,
        selectedNodeId: document.roots[0].id,
        selectedNodeIds: [document.roots[0].id],
        viewport: { x: 220, y: 260, scale: 1 },
        past: [],
        future: [],
        dirty: false,
        fileName: "未命名.mindmap.json",
      };
    }
    case "load_document":
      return {
        ...state,
        document: action.document,
        selectedNodeId: action.document.roots[0].id,
        selectedNodeIds: [action.document.roots[0].id],
        viewport: { x: 220, y: 260, scale: 1 },
        past: [],
        future: [],
        dirty: false,
        fileName: action.fileName,
      };
    case "mark_saved":
      return { ...state, dirty: false, fileName: action.fileName || state.fileName };
    case "select_node":
      return { ...state, selectedNodeId: action.nodeId, selectedNodeIds: [action.nodeId] };
    case "select_nodes": {
      const selectedNodeId = action.nodeIds[0] || state.selectedNodeId;
      return { ...state, selectedNodeId, selectedNodeIds: action.nodeIds.length ? action.nodeIds : [selectedNodeId] };
    }
    case "set_title":
      return pushHistory(state, { ...state.document, title: action.title });
    case "set_theme":
      return pushHistory(state, { ...state.document, theme: action.theme });
    case "add_root": {
      const position = nextRootPosition(state.document.roots);
      const root = createNode(`中心主题 ${state.document.roots.length + 1}`, position.x, position.y, colorChoices[state.document.roots.length % colorChoices.length]);
      return pushHistory(state, { ...state.document, roots: [...state.document.roots, root] }, root.id);
    }
    case "add_child": {
      const parent = findNode(state.document.roots, action.parentId);
      if (!parent) return state;
      const child = createNode("新节点", parent.x + getNodeWidth(parent) / 2 + 210, parent.y + parent.children.length * 110 - 40, parent.color);
      const roots = updateRoots(state.document.roots, action.parentId, (node) => ({
        ...node,
        collapsed: false,
        children: [...node.children, child],
      }));
      return pushHistory(state, { ...state.document, roots }, child.id);
    }
    case "add_sibling": {
      if (isRootNode(state.document.roots, action.nodeId)) {
        return reducer(state, { type: "add_root" });
      }
      const current = findNode(state.document.roots, action.nodeId);
      if (!current) return state;
      const sibling = createNode("同级节点", current.x, current.y + getNodeHeight(current) + 42, current.color);
      const roots = state.document.roots.map((root) => addSiblingInTree(root, action.nodeId, sibling));
      return pushHistory(state, { ...state.document, roots }, sibling.id);
    }
    case "delete_nodes": {
      const nodeIds = new Set(action.nodeIds);
      const rootDeleteCount = state.document.roots.filter((root) => nodeIds.has(root.id)).length;
      if (rootDeleteCount >= state.document.roots.length) return state;
      const roots = state.document.roots
        .filter((root) => !nodeIds.has(root.id))
        .map((root) => removeNodesFromTree(root, nodeIds));
      const guideLines = state.document.guideLines.filter((line) => !nodeIds.has(line.fromId) && !nodeIds.has(line.toId));
      return pushHistory(state, { ...state.document, roots, guideLines }, roots[0].id);
    }
    case "add_guide_line": {
      if (action.fromId === action.toId) return state;
      if (!nodeExists(state.document.roots, action.fromId) || !nodeExists(state.document.roots, action.toId)) return state;
      const exists = state.document.guideLines.some((line) => line.fromId === action.fromId && line.toId === action.toId);
      if (exists) return state;
      const guideLines = [...state.document.guideLines, { id: createId(), fromId: action.fromId, toId: action.toId }];
      return pushHistory(state, { ...state.document, guideLines }, action.toId);
    }
    case "delete_guide_lines_for_node": {
      const guideLines = state.document.guideLines.filter((line) => line.fromId !== action.nodeId && line.toId !== action.nodeId);
      if (guideLines.length === state.document.guideLines.length) return state;
      return pushHistory(state, { ...state.document, guideLines });
    }
    case "create_summary": {
      const sourceIds = [...new Set(action.sourceIds)].filter((id) => nodeExists(state.document.roots, id));
      if (!sourceIds.length) return state;
      const sourceNodes = sourceIds.flatMap((id) => {
        const node = findNode(state.document.roots, id);
        return node ? [node] : [];
      });
      const bounds = sourceNodes.reduce(
        (box, node) => {
          const nodeBounds = getNodeBounds(node);
          return {
            minX: Math.min(box.minX, nodeBounds.left),
            minY: Math.min(box.minY, nodeBounds.top),
            maxX: Math.max(box.maxX, nodeBounds.right),
            maxY: Math.max(box.maxY, nodeBounds.bottom),
          };
        },
        { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
      );
      const summary = createNode("反向汇总", bounds.maxX + 270, (bounds.minY + bounds.maxY) / 2, "#0f172a");
      summary.width = 210;
      summary.height = 92;
      summary.tags = [`汇总 ${sourceNodes.length} 个单元`];
      summary.notes = sourceNodes.map((node, index) => `${index + 1}. ${node.text}`).join("\n");
      const guideLines = [
        ...state.document.guideLines,
        ...sourceIds.map((fromId) => ({ id: createId(), fromId, toId: summary.id })),
      ];
      return pushHistory(state, { ...state.document, roots: [...state.document.roots, summary], guideLines }, summary.id);
    }
    case "update_node": {
      const roots = updateRoots(state.document.roots, action.nodeId, (node) => ({ ...node, ...action.patch }));
      return pushHistory(state, { ...state.document, roots });
    }
    case "move_nodes": {
      const roots = state.document.roots.map((root) => updateNodesByPosition(root, action.positions));
      const nextDocument = touch({ ...state.document, roots });
      if (action.trackHistory === false) {
        return { ...state, document: nextDocument, dirty: true };
      }
      return { ...pushHistory(state, nextDocument, state.selectedNodeId), selectedNodeIds: state.selectedNodeIds };
    }
    case "resize_node": {
      const width = clamp(action.width, MIN_NODE_WIDTH, MAX_NODE_WIDTH);
      const height = clamp(action.height, MIN_NODE_HEIGHT, MAX_NODE_HEIGHT);
      const roots = updateRoots(state.document.roots, action.nodeId, (node) => ({ ...node, width, height }));
      const nextDocument = touch({ ...state.document, roots });
      if (action.trackHistory === false) {
        return { ...state, document: nextDocument, dirty: true };
      }
      return pushHistory(state, nextDocument);
    }
    case "commit_geometry": {
      if (JSON.stringify(action.before.roots) === JSON.stringify(state.document.roots)) return state;
      return { ...state, past: [...state.past.slice(-80), action.before], future: [], dirty: true };
    }
    case "toggle_collapse": {
      const roots = updateRoots(state.document.roots, action.nodeId, (node) => ({ ...node, collapsed: !node.collapsed }));
      return pushHistory(state, { ...state.document, roots });
    }
    case "auto_layout": {
      const roots = layoutRoots(state.document.roots);
      return pushHistory(state, { ...state.document, roots });
    }
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      const selectedNodeId = findNode(previous.roots, state.selectedNodeId) ? state.selectedNodeId : previous.roots[0].id;
      return {
        ...state,
        document: previous,
        past: state.past.slice(0, -1),
        future: [cloneDocument(state.document), ...state.future],
        selectedNodeId,
        selectedNodeIds: [selectedNodeId],
        dirty: true,
      };
    }
    case "redo": {
      const next = state.future[0];
      if (!next) return state;
      const selectedNodeId = findNode(next.roots, state.selectedNodeId) ? state.selectedNodeId : next.roots[0].id;
      return {
        ...state,
        document: next,
        past: [...state.past, cloneDocument(state.document)],
        future: state.future.slice(1),
        selectedNodeId,
        selectedNodeIds: [selectedNodeId],
        dirty: true,
      };
    }
    case "set_viewport":
      return { ...state, viewport: action.viewport };
    default:
      return state;
  }
}

const initialDocument = createDocument();

function App() {
  const [state, dispatch] = useState<AppState>({
    document: initialDocument,
    selectedNodeId: initialDocument.roots[0].id,
    selectedNodeIds: [initialDocument.roots[0].id],
    viewport: { x: 220, y: 260, scale: 1 },
    past: [],
    future: [],
    dirty: false,
    fileName: "未命名.mindmap.json",
  });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("就绪");
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
  const [guideLineDraft, setGuideLineDraft] = useState<{ fromId: string } | null>(null);
  const [inlineEditor, setInlineEditor] = useState<{ nodeId: string; text: string } | null>(null);
  const [dragAllMode, setDragAllMode] = useState(false);
  const [fileHandle, setFileHandle] = useState<FileHandle | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const openInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{ ids: string[]; startPointer: NodePosition; startNodes: Record<string, NodePosition>; before: MindDocument } | null>(null);
  const resizeRef = useRef<{ nodeId: string; startPointer: NodePosition; startSize: NodeDimensions; before: MindDocument } | null>(null);
  const panRef = useRef<{ startPointer: NodePosition; startViewport: Viewport } | null>(null);
  const selectionRef = useRef<SelectionBox | null>(null);
  const inlineEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineEditorCommittedRef = useRef(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const visibleNodes = useMemo(() => flattenVisible(state.document.roots), [state.document.roots]);
  const allNodes = useMemo(() => flattenAll(state.document.roots), [state.document.roots]);
  const links = useMemo(() => collectLinks(state.document.roots), [state.document.roots]);
  const visibleNodeById = useMemo(() => new Map(visibleNodes.map((node) => [node.id, node])), [visibleNodes]);
  const visibleGuideLines = useMemo(
    () =>
      state.document.guideLines.flatMap((line) => {
        const from = visibleNodeById.get(line.fromId);
        const to = visibleNodeById.get(line.toId);
        return from && to ? [{ ...line, from, to }] : [];
      }),
    [state.document.guideLines, visibleNodeById],
  );
  const selectedNode = findNode(state.document.roots, state.selectedNodeId);
  const activeTheme = themes[state.document.theme];
  const selectedIsRoot = isRootNode(state.document.roots, state.selectedNodeId);
  const selectedNodeSet = useMemo(() => new Set(state.selectedNodeIds), [state.selectedNodeIds]);
  const selectedRootCount = state.document.roots.filter((root) => selectedNodeSet.has(root.id)).length;
  const canDeleteSelection = selectedRootCount < state.document.roots.length;
  const selectedGuideLineCount = state.document.guideLines.filter((line) => line.fromId === state.selectedNodeId || line.toId === state.selectedNodeId).length;
  const summarySourceIds = useMemo(() => {
    if (state.selectedNodeIds.length > 1) return state.selectedNodeIds;
    if (!selectedNode) return [];
    const descendants = flattenTree(selectedNode).filter((node) => node.id !== selectedNode.id).map((node) => node.id);
    return descendants.length ? descendants : [selectedNode.id];
  }, [selectedNode, state.selectedNodeIds]);
  const searchResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    return flattenVisible(state.document.roots).filter(
      (node) =>
        node.text.toLowerCase().includes(query) ||
        node.notes.toLowerCase().includes(query) ||
        node.tags.some((tag) => tag.toLowerCase().includes(query)),
    );
  }, [search, state.document.roots]);

  const setState = (action: Action) => dispatch((current) => reducer(current, action));

  function startGuideLineMode() {
    if (!selectedNode) return;
    setGuideLineDraft({ fromId: selectedNode.id });
    setStatus("辅助线模式：请点击要指向的目标单元");
  }

  function addGuideLineTo(targetNode: MindNode) {
    if (!guideLineDraft) return false;
    if (guideLineDraft.fromId === targetNode.id) {
      setGuideLineDraft(null);
      setStatus("已取消辅助线：起点和目标不能是同一个单元");
      return true;
    }
    setState({ type: "add_guide_line", fromId: guideLineDraft.fromId, toId: targetNode.id });
    setGuideLineDraft(null);
    setStatus("已添加辅助线");
    return true;
  }

  function createReverseSummary() {
    if (!summarySourceIds.length) return;
    setState({ type: "create_summary", sourceIds: summarySourceIds });
    setStatus(`已汇总 ${summarySourceIds.length} 个单元`);
  }

  function toggleDragAllMode() {
    setDragAllMode((enabled) => {
      setStatus(enabled ? "已退出整体拖拽模式" : "整体拖拽模式：拖任意单元即可移动全部单元");
      return !enabled;
    });
  }

  function startInlineEdit(node: MindNode) {
    inlineEditorCommittedRef.current = false;
    setInlineEditor({ nodeId: node.id, text: node.text });
    if (!selectedNodeSet.has(node.id)) setState({ type: "select_node", nodeId: node.id });
  }

  function commitInlineEdit() {
    if (!inlineEditor || inlineEditorCommittedRef.current) return;
    inlineEditorCommittedRef.current = true;
    const nextText = inlineEditor.text.trim() || "未命名节点";
    const currentNode = findNode(state.document.roots, inlineEditor.nodeId);
    if (currentNode && currentNode.text !== nextText) {
      setState({ type: "update_node", nodeId: inlineEditor.nodeId, patch: { text: nextText } });
      setStatus("已更新单元文字");
    }
    setInlineEditor(null);
  }

  function cancelInlineEdit() {
    inlineEditorCommittedRef.current = true;
    setInlineEditor(null);
    setStatus("已取消单元内编辑");
  }

  function clientToWorld(clientX: number, clientY: number) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - state.viewport.x) / state.viewport.scale,
      y: (clientY - rect.top - state.viewport.y) / state.viewport.scale,
    };
  }

  async function writeDocument(handle?: FileHandle | null) {
    const data = JSON.stringify(touch(state.document), null, 2);
    if (handle) {
      const writable = await handle.createWritable();
      await writable.write(data);
      await writable.close();
      setState({ type: "mark_saved", fileName: handle.name || state.fileName });
      setStatus("已保存到本地文件");
      return;
    }

    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = state.fileName || `${state.document.title}.mindmap.json`;
    link.click();
    URL.revokeObjectURL(url);
    setState({ type: "mark_saved" });
    setStatus("已下载 JSON 文档");
  }

  async function saveDocument(forcePicker = false) {
    try {
      const picker = (window as unknown as { showSaveFilePicker?: (options: object) => Promise<FileHandle> }).showSaveFilePicker;
      if ((forcePicker || !fileHandle) && picker) {
        const handle = await picker({
          suggestedName: `${state.document.title || "mind-map"}.mindmap.json`,
          types: [{ description: "Mind Map JSON", accept: { "application/json": [".json"] } }],
        });
        setFileHandle(handle);
        await writeDocument(handle);
        return;
      }
      await writeDocument(fileHandle);
    } catch (error) {
      if ((error as Error).name !== "AbortError") setStatus((error as Error).message);
    }
  }

  async function openWithPicker() {
    try {
      const picker = (window as unknown as { showOpenFilePicker?: (options: object) => Promise<FileHandle[]> }).showOpenFilePicker;
      if (!picker) {
        openInputRef.current?.click();
        return;
      }
      const [handle] = await picker({
        multiple: false,
        types: [{ description: "Mind Map JSON", accept: { "application/json": [".json"] } }],
      });
      const file = await handle.getFile?.();
      if (!file) throw new Error("无法读取文件。");
      const documentValue = normalizeDocument(JSON.parse(await file.text()));
      setFileHandle(handle);
      setState({ type: "load_document", document: documentValue, fileName: file.name });
      setStatus(`已打开 ${file.name}`);
    } catch (error) {
      if ((error as Error).name !== "AbortError") setStatus((error as Error).message);
    }
  }

  async function openFallback(file: File | undefined) {
    if (!file) return;
    try {
      const documentValue = normalizeDocument(JSON.parse(await file.text()));
      setFileHandle(null);
      setState({ type: "load_document", document: documentValue, fileName: file.name });
      setStatus(`已打开 ${file.name}`);
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      if (openInputRef.current) openInputRef.current.value = "";
    }
  }

  function exportPng() {
    const svg = svgRef.current;
    if (!svg || !visibleNodes.length) return;
    const bounds = visibleNodes.reduce(
      (box, node) => {
        const nodeBounds = getNodeBounds(node);
        return {
          minX: Math.min(box.minX, nodeBounds.left),
          minY: Math.min(box.minY, nodeBounds.top),
          maxX: Math.max(box.maxX, nodeBounds.right),
          maxY: Math.max(box.maxY, nodeBounds.bottom),
        };
      },
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
    const padding = 90;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("width", String(bounds.maxX - bounds.minX + padding * 2));
    clone.setAttribute("height", String(bounds.maxY - bounds.minY + padding * 2));
    clone.setAttribute("viewBox", `${bounds.minX - padding} ${bounds.minY - padding} ${bounds.maxX - bounds.minX + padding * 2} ${bounds.maxY - bounds.minY + padding * 2}`);
    clone.querySelector(".viewport-layer")?.removeAttribute("transform");

    const serialized = new XMLSerializer().serializeToString(clone);
    const image = new Image();
    const svgBlob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.width || 1200;
      canvas.height = image.height || 800;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = activeTheme.background;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      URL.revokeObjectURL(url);
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `${state.document.title || "mind-map"}.png`;
      link.click();
      setStatus("已导出 PNG 图片");
    };
    image.src = url;
  }

  function focusNode(node: MindNode) {
    const rect = svgRef.current?.getBoundingClientRect();
    setState({
      type: "set_viewport",
      viewport: {
        scale: state.viewport.scale,
        x: (rect?.width || 900) / 2 - node.x * state.viewport.scale,
        y: (rect?.height || 600) / 2 - node.y * state.viewport.scale,
      },
    });
    setState({ type: "select_node", nodeId: node.id });
  }

  useEffect(() => {
    if (!inlineEditor) return;
    inlineEditorRef.current?.focus();
    inlineEditorRef.current?.select();
  }, [inlineEditor?.nodeId]);

  useEffect(() => {
    if (!inlineEditor) return;
    function onOutsidePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest(".inline-node-editor")) return;
      commitInlineEdit();
    }
    window.addEventListener("pointerdown", onOutsidePointerDown, true);
    return () => window.removeEventListener("pointerdown", onOutsidePointerDown, true);
  }, [inlineEditor, state.document.roots]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveDocument(event.shiftKey);
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
        event.preventDefault();
        void openWithPicker();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setFileHandle(null);
        setState({ type: "new_document" });
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        setState({ type: event.shiftKey ? "redo" : "undo" });
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        setState({ type: "redo" });
      } else if (!isTyping && event.key === "Tab") {
        event.preventDefault();
        setState({ type: "add_child", parentId: state.selectedNodeId });
      } else if (!isTyping && event.key === "Enter") {
        event.preventDefault();
        setState({ type: "add_sibling", nodeId: state.selectedNodeId });
      } else if (!isTyping && (event.key === "Delete" || event.key === "Backspace")) {
        event.preventDefault();
        setState({ type: "delete_nodes", nodeIds: state.selectedNodeIds });
      } else if (!isTyping && event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (!isTyping && event.key === "Escape" && guideLineDraft) {
        event.preventDefault();
        setGuideLineDraft(null);
        setStatus("已退出辅助线模式");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state.selectedNodeId, state.selectedNodeIds, state.viewport.scale, state.document, fileHandle, guideLineDraft]);

  useEffect(() => {
    function onPointerMove(event: PointerEvent) {
      if (resizeRef.current) {
        const current = clientToWorld(event.clientX, event.clientY);
        const start = clientToWorld(resizeRef.current.startPointer.x, resizeRef.current.startPointer.y);
        setState({
          type: "resize_node",
          nodeId: resizeRef.current.nodeId,
          width: resizeRef.current.startSize.width + (current.x - start.x) * 2,
          height: resizeRef.current.startSize.height + (current.y - start.y) * 2,
          trackHistory: false,
        });
      } else if (dragRef.current) {
        const current = clientToWorld(event.clientX, event.clientY);
        const start = clientToWorld(dragRef.current.startPointer.x, dragRef.current.startPointer.y);
        const deltaX = current.x - start.x;
        const deltaY = current.y - start.y;
        const positions = Object.fromEntries(
          dragRef.current.ids.map((id) => {
            const startNode = dragRef.current?.startNodes[id];
            return [id, { x: (startNode?.x || 0) + deltaX, y: (startNode?.y || 0) + deltaY }];
          }),
        );
        setState({ type: "move_nodes", positions, trackHistory: false });
      } else if (selectionRef.current) {
        const nextBox = { ...selectionRef.current, current: clientToWorld(event.clientX, event.clientY) };
        selectionRef.current = nextBox;
        setSelectionBox(nextBox);
      } else if (panRef.current) {
        setState({
          type: "set_viewport",
          viewport: {
            ...panRef.current.startViewport,
            x: panRef.current.startViewport.x + event.clientX - panRef.current.startPointer.x,
            y: panRef.current.startViewport.y + event.clientY - panRef.current.startPointer.y,
          },
        });
      }
    }

    function onPointerUp() {
      if (resizeRef.current) {
        setState({ type: "commit_geometry", before: resizeRef.current.before });
        resizeRef.current = null;
      }
      if (dragRef.current) {
        setState({ type: "commit_geometry", before: dragRef.current.before });
        dragRef.current = null;
      }
      if (selectionRef.current) {
        const selectedIds = visibleNodes.filter((node) => nodeIntersectsBox(node, normalizeBox(selectionRef.current!))).map((node) => node.id);
        if (selectedIds.length) {
          setState({ type: "select_nodes", nodeIds: selectedIds });
          setStatus(`已选中 ${selectedIds.length} 个节点`);
        }
        selectionRef.current = null;
        setSelectionBox(null);
      }
      panRef.current = null;
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [state.viewport, visibleNodes]);

  return (
    <main className="app" style={{ "--accent": activeTheme.accent } as CSSProperties & Record<string, string>}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">M</span>
          <div>
            <input className="title-input" value={state.document.title} onChange={(event) => setState({ type: "set_title", title: event.target.value })} aria-label="文档标题" />
            <span className="file-state">{state.dirty ? "未保存" : "已保存"} / {state.fileName}</span>
          </div>
        </div>
        <nav className="actions" aria-label="文档操作">
          <button onClick={() => { setFileHandle(null); setState({ type: "new_document" }); }} title="新建 Ctrl+N">新建</button>
          <button onClick={() => void openWithPicker()} title="打开 Ctrl+O">打开</button>
          <button onClick={() => void saveDocument(false)} title="保存 Ctrl+S">保存</button>
          <button onClick={() => void saveDocument(true)} title="另存为 Ctrl+Shift+S">另存为</button>
          <span className="divider" />
          <button onClick={() => setState({ type: "undo" })} disabled={!state.past.length} title="撤销 Ctrl+Z">撤销</button>
          <button onClick={() => setState({ type: "redo" })} disabled={!state.future.length} title="重做 Ctrl+Y">重做</button>
          <button onClick={exportPng}>导出 PNG</button>
          <select value={state.document.theme} onChange={(event) => setState({ type: "set_theme", theme: event.target.value as ThemeName })} aria-label="主题">
            {Object.entries(themes).map(([key, theme]) => (
              <option key={key} value={key}>{theme.label}</option>
            ))}
          </select>
        </nav>
      </header>

      <section className="workspace">
        <aside className="left-panel">
          <div className="tool-group">
            <button className="primary" onClick={() => setState({ type: "add_child", parentId: state.selectedNodeId })}>新增子节点</button>
            <button onClick={() => setState({ type: "add_sibling", nodeId: state.selectedNodeId })}>{selectedIsRoot ? "新增中心主题" : "新增同级"}</button>
            <button onClick={() => setState({ type: "add_root" })}>新增导图</button>
            <button onClick={() => setState({ type: "delete_nodes", nodeIds: state.selectedNodeIds })} disabled={!canDeleteSelection}>
              {state.selectedNodeIds.length > 1 ? `删除选中 ${state.selectedNodeIds.length} 个` : "删除节点"}
            </button>
            <button onClick={() => setState({ type: "auto_layout" })}>自动布局</button>
            <button onClick={createReverseSummary} disabled={!summarySourceIds.length} title="框选多个单元后汇总；只选父单元时汇总其展开子树">
              反向汇总{summarySourceIds.length > 1 ? ` ${summarySourceIds.length}` : ""}
            </button>
            <button className={dragAllMode ? "active-tool" : ""} onClick={toggleDragAllMode} title="开启后拖任意单元都会移动全部单元">
              整体拖拽
            </button>
            <button className={guideLineDraft ? "active-tool" : ""} onClick={startGuideLineMode} disabled={!selectedNode} title="先选起点，再点击目标单元">
              辅助线
            </button>
            <button onClick={() => setState({ type: "delete_guide_lines_for_node", nodeId: state.selectedNodeId })} disabled={!selectedGuideLineCount}>
              清除辅助线{selectedGuideLineCount ? ` ${selectedGuideLineCount}` : ""}
            </button>
          </div>

          <div className="tool-group">
            <label className="field-label" htmlFor="search">搜索</label>
            <input ref={searchRef} id="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="文本、备注或标签" />
            <div className="results">
              {searchResults.map((node) => (
                <button key={node.id} onClick={() => focusNode(node)}>{node.text}</button>
              ))}
              {search && !searchResults.length ? <span className="empty">没有结果</span> : null}
            </div>
          </div>

          <div className="tool-group compact">
            <button onClick={() => setState({ type: "set_viewport", viewport: { ...state.viewport, scale: Math.min(2, state.viewport.scale + 0.1) } })}>放大</button>
            <button onClick={() => setState({ type: "set_viewport", viewport: { ...state.viewport, scale: Math.max(0.35, state.viewport.scale - 0.1) } })}>缩小</button>
            <button onClick={() => setState({ type: "set_viewport", viewport: { x: 220, y: 260, scale: 1 } })}>适配</button>
          </div>

          <div className="shortcut-list">
            <strong>快捷键</strong>
            <span>Tab 子节点</span>
            <span>Enter 同级/中心主题</span>
            <span>Delete 删除</span>
            <span>/ 搜索</span>
          </div>
        </aside>

        <section className="canvas-shell">
          <svg
            ref={svgRef}
            className="canvas"
            style={{ backgroundColor: activeTheme.background }}
            onWheel={(event) => {
              event.preventDefault();
              const nextScale = Math.min(2, Math.max(0.35, state.viewport.scale - event.deltaY * 0.001));
              setState({ type: "set_viewport", viewport: { ...state.viewport, scale: nextScale } });
            }}
            onPointerDown={(event) => {
              const target = event.target as Element;
              if (!target.closest(".mind-node")) {
                if (inlineEditor) {
                  commitInlineEdit();
                  return;
                }
                if (guideLineDraft) {
                  setGuideLineDraft(null);
                  setStatus("已退出辅助线模式");
                  return;
                }
                if (event.altKey || event.button === 1) {
                  panRef.current = { startPointer: { x: event.clientX, y: event.clientY }, startViewport: state.viewport };
                  return;
                }
                const start = clientToWorld(event.clientX, event.clientY);
                const box = { start, current: start };
                selectionRef.current = box;
                setSelectionBox(box);
              }
            }}
          >
            <defs>
              <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke={activeTheme.grid} strokeWidth="1" />
              </pattern>
              <marker id="guide-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" />
              </marker>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)" />
            <g className="viewport-layer" transform={`translate(${state.viewport.x} ${state.viewport.y}) scale(${state.viewport.scale})`}>
              {selectionBox ? (
                <rect
                  className="selection-box"
                  x={normalizeBox(selectionBox).minX}
                  y={normalizeBox(selectionBox).minY}
                  width={normalizeBox(selectionBox).maxX - normalizeBox(selectionBox).minX}
                  height={normalizeBox(selectionBox).maxY - normalizeBox(selectionBox).minY}
                />
              ) : null}

              {links.map((link) => {
                const from = getNodeBounds(link.from);
                const to = getNodeBounds(link.to);
                const gap = Math.max(110, (to.left - from.right) / 2);
                return (
                  <path
                    key={`${link.from.id}-${link.to.id}`}
                    className="link"
                    d={`M ${from.right} ${link.from.y} C ${from.right + gap} ${link.from.y}, ${to.left - gap} ${link.to.y}, ${to.left} ${link.to.y}`}
                  />
                );
              })}

              {visibleGuideLines.map((line) => (
                <path
                  key={line.id}
                  className="guide-line"
                  d={getGuideLinePath(line.from, line.to)}
                  markerEnd="url(#guide-arrow)"
                />
              ))}

              {visibleNodes.map((node) => {
                const selected = selectedNodeSet.has(node.id);
                const width = getNodeWidth(node);
                const height = getNodeHeight(node);
                const meta = node.tags.slice(0, 2).join(" / ") || (node.children.length ? `${node.children.length} 个子节点` : "可继续扩展");
                const metaLine = wrapText(meta, Math.max(6, Math.floor((width - 36) / 11)), 1)[0];
                const isEditing = inlineEditor?.nodeId === node.id;
                return (
                  <g
                    key={node.id}
                    className={`mind-node ${selected ? "selected" : ""}`}
                    transform={`translate(${node.x - width / 2} ${node.y - height / 2})`}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      startInlineEdit(node);
                    }}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      if (addGuideLineTo(node)) return;
                      const ids = dragAllMode ? allNodes.map((visibleNode) => visibleNode.id) : selectedNodeSet.has(node.id) ? state.selectedNodeIds : [node.id];
                      if (!dragAllMode && !selectedNodeSet.has(node.id)) setState({ type: "select_node", nodeId: node.id });
                      const startNodes = Object.fromEntries(
                        allNodes.filter((visibleNode) => ids.includes(visibleNode.id)).map((visibleNode) => [visibleNode.id, { x: visibleNode.x, y: visibleNode.y }]),
                      );
                      dragRef.current = { ids, startPointer: { x: event.clientX, y: event.clientY }, startNodes, before: cloneDocument(state.document) };
                    }}
                  >
                    <rect width={width} height={height} rx="8" fill="#ffffff" stroke={selected ? activeTheme.accent : "#cbd5e1"} strokeWidth={selected ? 3 : 1.5} />
                    <rect width="8" height={height} rx="4" fill={node.color} />
                    <foreignObject x="16" y="10" width={width - 32} height={height - 20} className={isEditing ? "node-editor-object" : "node-content-object"}>
                      {isEditing ? (
                        <textarea
                          ref={inlineEditorRef}
                          className="inline-node-editor"
                          value={inlineEditor?.text ?? ""}
                          onBlur={commitInlineEdit}
                          onChange={(event) => setInlineEditor({ nodeId: node.id, text: event.target.value })}
                          onKeyDown={(event) => {
                            event.stopPropagation();
                            if (event.key === "Escape") {
                              event.preventDefault();
                              cancelInlineEdit();
                            } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                              event.preventDefault();
                              commitInlineEdit();
                            }
                          }}
                          onPointerDown={(event) => event.stopPropagation()}
                        />
                      ) : (
                        <div className="node-content">
                          <div className="node-title-text">{node.text || "未命名节点"}</div>
                          <div className="node-meta-text">{metaLine}</div>
                        </div>
                      )}
                    </foreignObject>
                    {node.children.length ? (
                      <g
                        className="collapse-control"
                        transform={`translate(${width - 28} 10)`}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          setState({ type: "toggle_collapse", nodeId: node.id });
                        }}
                      >
                        <circle r="11" cx="11" cy="11" fill="#f8fafc" stroke="#cbd5e1" />
                        <text x="11" y="15" textAnchor="middle">{node.collapsed ? "+" : "-"}</text>
                      </g>
                    ) : null}
                    {selected ? (
                      <g
                        className="resize-handle"
                        transform={`translate(${width - 18} ${height - 18})`}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          resizeRef.current = {
                            nodeId: node.id,
                            startPointer: { x: event.clientX, y: event.clientY },
                            startSize: { width, height },
                            before: cloneDocument(state.document),
                          };
                        }}
                      >
                        <rect width="18" height="18" rx="4" />
                        <path d="M5 13 L13 5 M9 13 L13 9" />
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </g>
          </svg>
          <div className="statusbar">
            <span>{status}</span>
            <span>{state.document.roots.length} 张导图 / {visibleNodes.length} 个可见节点 / 已选 {state.selectedNodeIds.length} 个 / 缩放 {Math.round(state.viewport.scale * 100)}%</span>
          </div>
        </section>

        <aside className="right-panel">
          {selectedNode ? (
            <>
              <h2>{selectedIsRoot ? "中心主题属性" : "节点属性"}</h2>
              <label className="field-label" htmlFor="node-text">文本</label>
              <textarea id="node-text" className="node-text-editor" value={selectedNode.text} onChange={(event) => setState({ type: "update_node", nodeId: selectedNode.id, patch: { text: event.target.value } })} />

              <label className="field-label">尺寸</label>
              <div className="size-grid">
                <input
                  aria-label="节点宽度"
                  type="number"
                  min={MIN_NODE_WIDTH}
                  max={MAX_NODE_WIDTH}
                  value={getNodeWidth(selectedNode)}
                  onChange={(event) => setState({ type: "resize_node", nodeId: selectedNode.id, width: Number(event.target.value), height: getNodeHeight(selectedNode) })}
                />
                <input
                  aria-label="节点高度"
                  type="number"
                  min={MIN_NODE_HEIGHT}
                  max={MAX_NODE_HEIGHT}
                  value={getNodeHeight(selectedNode)}
                  onChange={(event) => setState({ type: "resize_node", nodeId: selectedNode.id, width: getNodeWidth(selectedNode), height: Number(event.target.value) })}
                />
              </div>

              <label className="field-label">颜色</label>
              <div className="swatches">
                {colorChoices.map((color) => (
                  <button key={color} className={selectedNode.color === color ? "active" : ""} style={{ backgroundColor: color }} onClick={() => setState({ type: "update_node", nodeId: selectedNode.id, patch: { color } })} aria-label={`设置颜色 ${color}`} />
                ))}
              </div>

              <label className="field-label" htmlFor="node-tags">标签</label>
              <input
                id="node-tags"
                value={selectedNode.tags.join(", ")}
                onChange={(event) => setState({
                  type: "update_node",
                  nodeId: selectedNode.id,
                  patch: { tags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) },
                })}
                placeholder="规划, 灵感"
              />

              <label className="field-label" htmlFor="node-notes">备注</label>
              <textarea id="node-notes" value={selectedNode.notes} onChange={(event) => setState({ type: "update_node", nodeId: selectedNode.id, patch: { notes: event.target.value } })} />

              <div className="node-actions">
                <button onClick={() => setState({ type: "toggle_collapse", nodeId: selectedNode.id })} disabled={!selectedNode.children.length}>
                  {selectedNode.collapsed ? "展开分支" : "折叠分支"}
                </button>
              </div>
            </>
          ) : (
            <p className="empty">请选择一个节点</p>
          )}
        </aside>
      </section>

      <input ref={openInputRef} className="hidden-input" type="file" accept=".json,.mindmap.json,application/json" onChange={(event) => void openFallback(event.target.files?.[0])} />
    </main>
  );
}

export default App;
