"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type FeedbackTag =
  | "low_value"
  | "too_generic"
  | "missing_data"
  | "duplicate"
  | "want_more_cases"
  | "want_more_business"
  | "want_more_pm"
  | "keep_this_style";

type DetectedModule = {
  id: string;
  title: string;
  tagName: string;
};

type TextComment = {
  id: string;
  moduleId: string;
  moduleTitle: string;
  selectedText: string;
  tag: FeedbackTag;
  content: string;
  createdAt: string;
};

const STORAGE_KEY = "ai-brief-reader-text-comments-v1";

const tagLabelMap: Record<FeedbackTag, string> = {
  low_value: "价值不大",
  too_generic: "太概括",
  missing_data: "缺少数据支撑",
  duplicate: "和之前重复",
  want_more_cases: "想看更多案例",
  want_more_business: "想看更多商业化视角",
  want_more_pm: "想看更多产品经理视角",
  keep_this_style: "这种内容要保留",
};

function Pill({
  children,
  tone = "slate",
}: {
  children: React.ReactNode;
  tone?: "slate" | "blue" | "purple" | "green" | "red" | "amber";
}) {
  const tones = {
    slate: "bg-slate-100 text-slate-700",
    blue: "bg-blue-100 text-blue-700",
    purple: "bg-violet-100 text-violet-700",
    green: "bg-emerald-100 text-emerald-700",
    red: "bg-red-100 text-red-700",
    amber: "bg-amber-100 text-amber-700",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

function SectionTitle({
  eyebrow,
  title,
  desc,
}: {
  eyebrow: string;
  title: string;
  desc?: string;
}) {
  return (
    <div className="mb-5">
      <div className="text-xs uppercase tracking-[0.22em] text-slate-400">
        {eyebrow}
      </div>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
        {title}
      </h2>
      {desc ? (
        <p className="mt-2 text-sm leading-6 text-slate-600">{desc}</p>
      ) : null}
    </div>
  );
}

function extractModulesFromHtml(html: string): DetectedModule[] {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    const results: DetectedModule[] = [];
    const seen = new Set<string>();

    const candidates = Array.from(
      doc.querySelectorAll<HTMLElement>(
        "section[id], article[id], div[id], main[id], [data-module-id], h1[id], h2[id], h3[id]"
      )
    );

    for (const el of candidates) {
      const rawId =
        el.getAttribute("data-module-id") ||
        el.getAttribute("id") ||
        "";

      if (!rawId || seen.has(rawId)) continue;

      const heading =
        el.querySelector("h1, h2, h3, h4, h5, h6")?.textContent?.trim() ||
        el.getAttribute("aria-label") ||
        el.getAttribute("data-title") ||
        el.textContent?.trim().slice(0, 40) ||
        rawId;

      const title = heading.replace(/\s+/g, " ").trim();
      if (!title) continue;

      seen.add(rawId);
      results.push({
        id: rawId,
        title,
        tagName: el.tagName.toLowerCase(),
      });
    }

    return results;
  } catch (error) {
    console.error("模块提取失败：", error);
    return [];
  }
}

function getNearestModuleFromNode(
  node: Node | null,
  modules: DetectedModule[]
): { moduleId: string; moduleTitle: string } {
  if (!node) {
    return {
      moduleId: "unknown-module",
      moduleTitle: "未识别模块",
    };
  }

  let current: Node | null = node;

  while (current) {
    if (current instanceof Element) {
      const id =
        current.getAttribute("data-module-id") || current.getAttribute("id");

      if (id) {
        const matched = modules.find((m) => m.id === id);
        if (matched) {
          return {
            moduleId: matched.id,
            moduleTitle: matched.title,
          };
        }

        return {
          moduleId: id,
          moduleTitle: id,
        };
      }
    }

    current = current.parentNode;
  }

  return {
    moduleId: "unknown-module",
    moduleTitle: "未识别模块",
  };
}

function downloadTextFile(
  fileName: string,
  content: string,
  mimeType: string
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  URL.revokeObjectURL(url);
}

function sanitizeFileBaseName(name: string) {
  return (name || "ai-brief")
    .replace(/\.html?$/i, "")
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "_")
    .slice(0, 80);
}

function buildMarkdownFromComments(
  sourceFileName: string,
  comments: TextComment[],
  tagMap: Record<FeedbackTag, string>
) {
  const lines: string[] = [];

  lines.push(`# AI 晨报评论反馈`);
  lines.push("");
  lines.push(`- 源文件：${sourceFileName || "未命名 HTML"}`);
  lines.push(`- 导出时间：${new Date().toLocaleString("zh-CN")}`);
  lines.push(`- 评论总数：${comments.length}`);
  lines.push("");

  if (comments.length === 0) {
    lines.push(`暂无评论。`);
    return lines.join("\n");
  }

  comments.forEach((item, index) => {
    lines.push(`## ${index + 1}. ${item.moduleTitle}`);
    lines.push("");
    lines.push(`- 模块 ID：${item.moduleId}`);
    lines.push(`- 标签：${tagMap[item.tag]}`);
    lines.push(`- 评论时间：${item.createdAt}`);
    lines.push("");
    lines.push(`### 选中文字`);
    lines.push(`> ${item.selectedText.replace(/\n/g, "\n> ")}`);
    lines.push("");
    lines.push(`### 评论内容`);
    lines.push(item.content);
    lines.push("");
  });

  return lines.join("\n");
}

export default function Page() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [htmlContent, setHtmlContent] = useState("");
  const [fileName, setFileName] = useState("");
  const [iframeUrl, setIframeUrl] = useState("");
  const [fileError, setFileError] = useState("");

  const [modules, setModules] = useState<DetectedModule[]>([]);
  const [comments, setComments] = useState<TextComment[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  const [isFeedbackOpen, setIsFeedbackOpen] = useState(true);
  const [isSelectMode, setIsSelectMode] = useState(false);

  const [selectedTag, setSelectedTag] =
    useState<FeedbackTag>("want_more_cases");
  const [draft, setDraft] = useState("");

  const [selectedModuleId, setSelectedModuleId] = useState("");
  const [selectedModuleTitle, setSelectedModuleTitle] = useState("");
  const [selectedText, setSelectedText] = useState("");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        setComments(JSON.parse(raw));
      }
    } catch (error) {
      console.error("读取评论失败：", error);
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(comments));
    } catch (error) {
      console.error("保存评论失败：", error);
    }
  }, [comments, isLoaded]);

  useEffect(() => {
    if (!htmlContent) {
      setIframeUrl("");
      setModules([]);
      return;
    }

    const nextModules = extractModulesFromHtml(htmlContent);
    setModules(nextModules);

    const blob = new Blob([htmlContent], {
      type: "text/html;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    setIframeUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [htmlContent]);

  const commentCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of comments) {
      map.set(item.moduleId, (map.get(item.moduleId) || 0) + 1);
    }
    return map;
  }, [comments]);

  const hasUploadedFile = Boolean(iframeUrl);

  const handleOpenFilePicker = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileError("");

    if (!file.name.toLowerCase().endsWith(".html")) {
      setFileError("请选择 .html 文件");
      return;
    }

    try {
      const text = await file.text();
      setHtmlContent(text);
      setFileName(file.name);
      setDraft("");
      setSelectedText("");
      setSelectedModuleId("");
      setSelectedModuleTitle("");
      setIsSelectMode(false);
    } catch (error) {
      console.error(error);
      setFileError("文件读取失败，请重新选择");
    }
  };

  const handleClearAllComments = () => {
    const confirmed = window.confirm("确定要清空所有已保存评论吗？");
    if (!confirmed) return;
    setComments([]);
  };

  const handleDeleteComment = (id: string) => {
    setComments((prev) => prev.filter((item) => item.id !== id));
  };

  const jumpToModule = (moduleId: string) => {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!doc) return;

    let target = doc.getElementById(moduleId);

    if (!target) {
      target = doc.querySelector(`[data-module-id="${moduleId}"]`);
    }

    if (target && "scrollIntoView" in target) {
      target.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const handleSaveComment = () => {
    const content = draft.trim();
    const text = selectedText.trim();
  
    if (!content || !text) return;
  
    const next: TextComment = {
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`,
      moduleId: "text-selection",
      moduleTitle: "文字选中评论",
      selectedText: text,
      tag: selectedTag,
      content,
      createdAt: new Date().toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
  
    setComments((prev) => [next, ...prev]);
    setDraft("");
    setSelectedText("");
  };

  const handleExportMarkdown = () => {
    const baseName = sanitizeFileBaseName(fileName);
    const markdown = buildMarkdownFromComments(fileName, comments, tagLabelMap);

    downloadTextFile(
      `${baseName}_feedback.md`,
      markdown,
      "text/markdown;charset=utf-8"
    );
  };

  useEffect(() => {
    if (!isSelectMode) return;

    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!doc) return;

    const handleMouseUp = () => {
      const selection = doc.getSelection();
      const text = selection?.toString().trim() || "";
    
      if (!text) return;
    
      setSelectedText(text);
      setDraft("");
      setIsFeedbackOpen(true);
    };

    doc.addEventListener("mouseup", handleMouseUp);

    return () => {
      doc.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isSelectMode, modules, iframeUrl]);

  if (!hasUploadedFile) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <div className="mx-auto flex min-h-screen max-w-4xl items-center justify-center px-6 py-10">
          <div className="w-full rounded-[32px] bg-white p-10 text-center shadow-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Pill tone="purple">AI Brief Reader</Pill>
              <Pill tone="blue">文字选中评论</Pill>
              <Pill tone="green">上传后开始工作</Pill>
            </div>

            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-slate-950">
              先导入你的 HTML 晨报
            </h1>

            <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-slate-600">
              上传后，你可以在阅读区直接选中文字内容，并把反馈导出为
              Markdown 文件。
            </p>

            <button
              onClick={handleOpenFilePicker}
              className="mt-8 rounded-2xl bg-slate-900 px-6 py-4 text-sm font-medium text-white transition hover:bg-slate-800"
            >
              选择 HTML 文件
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".html,text/html"
              onChange={handleFileChange}
              className="hidden"
            />

            {fileError ? (
              <div className="mt-5 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-100">
                {fileError}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <button
        onClick={() => setIsFeedbackOpen((v) => !v)}
        className="fixed right-4 top-1/2 z-50 -translate-y-1/2 rounded-full bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-lg transition hover:bg-slate-800"
      >
        {isFeedbackOpen ? "收起" : "展开"}
      </button>

      <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10">
        <header className="mb-8 rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-3">
            <Pill tone="purple">AI 每日晨报</Pill>
            <Pill tone="blue">选中文字评论 V1</Pill>
            <Pill tone="green">导出 feedback.md</Pill>
          </div>

          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-slate-950">
            HTML 晨报阅读与文字评论系统
          </h1>

          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            点击“进入选中模式”后，你可以在阅读区直接选中文字，再对这段文字写评论。
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div className="rounded-2xl bg-slate-100 px-4 py-3 text-sm text-slate-700">
              当前文件：{fileName}
            </div>
            <div className="rounded-2xl bg-slate-100 px-4 py-3 text-sm text-slate-700">
              评论数：{comments.length}
            </div>

            <button
              onClick={() => setIsSelectMode((v) => !v)}
              className={`rounded-2xl px-4 py-3 text-sm font-medium text-white transition ${
                isSelectMode
                  ? "bg-red-600 hover:bg-red-700"
                  : "bg-blue-600 hover:bg-blue-700"
              }`}
            >
              {isSelectMode ? "退出选中模式" : "进入选中模式"}
            </button>

            <button
              onClick={handleOpenFilePicker}
              className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            >
              重新导入 HTML
            </button>

            <button
              onClick={handleExportMarkdown}
              className="rounded-2xl bg-blue-600 px-4 py-3 text-sm font-medium text-white transition hover:bg-blue-700"
            >
              导出 feedback.md
            </button>

            <button
              onClick={handleClearAllComments}
              className="rounded-2xl bg-red-600 px-4 py-3 text-sm font-medium text-white transition hover:bg-red-700"
            >
              清空全部评论
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".html,text/html"
            onChange={handleFileChange}
            className="hidden"
          />
        </header>

        <div className="flex items-start gap-6">
          <section
            className={`min-w-0 flex-1 transition-all duration-300 ${
              isFeedbackOpen ? "lg:max-w-[calc(100%-28rem)]" : "max-w-full"
            }`}
          >
            <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <SectionTitle
                eyebrow="Report Viewer"
                title="HTML 晨报阅读区"
                desc={
                  isSelectMode
                    ? "当前是选中模式：请直接在阅读区中选择一段文字。"
                    : "点击上方“进入选中模式”后，即可开始文字评论。"
                }
              />

              <div className="overflow-hidden rounded-2xl bg-slate-50 ring-1 ring-slate-200">
                <iframe
                  ref={iframeRef}
                  title="AI Brief HTML Viewer"
                  src={iframeUrl}
                  className="h-[820px] w-full bg-white"
                />
              </div>
            </div>
          </section>

          {isFeedbackOpen ? (
            <aside className="sticky top-4 h-[calc(100vh-2rem)] w-[26rem] shrink-0 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
              <div className="flex h-full flex-col">
                <div className="border-b border-slate-200 p-6">
                  <div className="text-xs uppercase tracking-[0.22em] text-slate-400">
                    Feedback Panel
                  </div>
                  <h2 className="mt-2 text-2xl font-semibold text-slate-950">
                    文字评论区
                  </h2>
                  <p className="mt-3 text-sm leading-7 text-slate-600">
                    先进入选中模式，再在阅读区中选中文字。
                  </p>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-6">
                  {selectedText ? (
                    <div className="space-y-4">
                      <div>
                        <div className="mb-2 text-sm font-medium text-slate-700">
                          已选中文字
                        </div>
                        <div className="max-h-44 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                          {selectedText}
                        </div>
                      </div>

                      <div>
                        <label className="mb-2 block text-sm font-medium text-slate-700">
                          反馈标签
                        </label>
                        <select
                          value={selectedTag}
                          onChange={(e) =>
                            setSelectedTag(e.target.value as FeedbackTag)
                          }
                          className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-blue-500"
                        >
                          {Object.entries(tagLabelMap).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-2 block text-sm font-medium text-slate-700">
                          评论内容
                        </label>
                        <textarea
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          placeholder="比如：这段内容有价值，但太概括，希望补更多案例或数据。"
                          className="min-h-[140px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm leading-6 outline-none transition focus:border-blue-500"
                        />
                      </div>

                      <button
                        onClick={handleSaveComment}
                        className="w-full rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
                      >
                        保存这条评论
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-500 ring-1 ring-slate-200">
                      还没有选中文字。点击“进入选中模式”，然后在左侧阅读区中选一段文字。
                    </div>
                  )}

                  <div className="mt-8">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-lg font-semibold text-slate-950">
                        已保存评论
                      </h3>
                      <div className="text-xs text-slate-500">
                        {comments.length} 条
                      </div>
                    </div>

                    <div className="mt-4 space-y-3">
                      {comments.length === 0 ? (
                        <div className="rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-500 ring-1 ring-slate-200">
                          还没有评论。先选中文字，再保存评论。
                        </div>
                      ) : (
                        comments.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200"
                          >
                            <button
                              onClick={() => jumpToModule(item.moduleId)}
                              className="w-full text-left"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="line-clamp-1 text-sm font-medium text-slate-900">
                                  {item.moduleTitle}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {item.createdAt}
                                </div>
                              </div>

                              <div className="mt-2 inline-flex rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-medium text-blue-700">
                                {tagLabelMap[item.tag]}
                              </div>

                              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-600">
                                {item.selectedText}
                              </div>

                              <p className="mt-3 text-sm leading-6 text-slate-600">
                                {item.content}
                              </p>
                            </button>

                            <button
                              onClick={() => handleDeleteComment(item.id)}
                              className="mt-3 rounded-full bg-red-50 px-3 py-2 text-xs font-medium text-red-700 transition hover:bg-red-100"
                            >
                              删除这条评论
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}