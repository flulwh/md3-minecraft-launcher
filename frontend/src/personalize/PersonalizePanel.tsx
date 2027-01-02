import { For, Show, createMemo, createResource, createSignal, onMount, type JSX } from "solid-js";
import { usePageActive } from "../layout/pageActivity";
import { downloadText } from "../lib/toolkit";
import { initPersonalize } from "./index";
import { BackdropScene } from "./Backdrop";
import { MEDIA_ACCEPT, MEDIA_LIMITS, addMedia, loadMedia, mediaList, mediaUrl, removeMedia, type MediaMeta } from "./media";
import { PRESETS } from "./presets";
import { reducedMotion } from "./runtime";
import { DEFAULT_CONFIG, MAX_IMPORT_CHARS, PAGES, PAGE_LABELS, RANGES, type NumberKey, type PageId, type PersonalizeConfig, type WallpaperRef } from "./schema";
import { config, deleteProfile, exportConfig, forgetMedia, importConfig, loadProfile, profiles, resetConfig, saveProfile, setGlassMode, updateConfig, usePreset } from "./store";
import { FALLBACKS, builtinUrl } from "./wallpaper";
import "./panel.css";

const TABS = [["presets", "预设"], ["wallpaper", "壁纸"], ["effects", "特效"], ["glass", "玻璃"], ["look", "色彩与字体"], ["motion", "动效与性能"], ["manage", "方案管理"]] as const;
type Tab = (typeof TABS)[number][0];
type Options<T extends string> = ReadonlyArray<readonly [T, string]>;

const pct = (v: number) => `${Math.round(v * 100)}%`;
const px = (v: number) => `${v}px`;
const times = (v: number) => `${v.toFixed(2)}×`;

function Range(props: { k: NumberKey; label: string; fmt?: (v: number) => string; disabled?: boolean }) {
  const [min, max, step] = RANGES[props.k];
  return (
    <label class="pz-field" classList={{ "is-disabled": props.disabled }}>
      <span class="pz-field__head"><span>{props.label}</span><span class="pz-field__value">{(props.fmt ?? pct)(config()[props.k])}</span></span>
      <input type="range" aria-label={props.label} min={min} max={max} step={step} value={config()[props.k]} disabled={props.disabled}
        style={{ "--pz-fill": `${Math.max(0, Math.min(100, ((config()[props.k] - min) / (max - min || 1)) * 100))}%` }}
        onInput={(e) => updateConfig({ [props.k]: Number(e.currentTarget.value) })} />
    </label>
  );
}

function Choice<T extends string>(props: { label: string; value: T; options: Options<T>; onChange: (v: T) => void }) {
  return (
    <div class="pz-field">
      <span class="pz-field__head">{props.label}</span>
      <div class="pz-chips" role="group" aria-label={props.label}>
        <For each={props.options}>{([v, text]) => (
          <button type="button" class="pz-chip" aria-pressed={props.value === v} onClick={() => props.onChange(v)}>{text}</button>
        )}</For>
      </div>
    </div>
  );
}

function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="pz-toggle">
      <input type="checkbox" role="switch" checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

function MediaThumb(props: { meta: MediaMeta }) {
  const [url] = createResource(() => (props.meta.kind === "image" ? props.meta.id : false), mediaUrl);
  return <Show when={url.state === "ready" && url()} fallback={<span class="pz-thumb__video" classList={{ "is-loading": url.loading }}>{url.loading ? "" : props.meta.kind === "image" ? "图片" : "视频"}</span>}><img src={url()!} alt="" loading="lazy" /></Show>;
}

function Thumb(props: { label: string; active: boolean; bg?: string; onClick: () => void; children?: JSX.Element }) {
  return (
    <button type="button" class="pz-thumb" aria-pressed={props.active} title={props.label} onClick={props.onClick} style={{ background: props.bg }}>
      {props.children}
      <span class="pz-thumb__label">{props.label}</span>
    </button>
  );
}

function WallpaperPicker(props: { selected: (ref: WallpaperRef) => boolean; onPick: (ref: WallpaperRef) => void; auto?: PageId }) {
  return (
    <div class="pz-thumbs">
      <Show when={props.auto}>{(page) => (
        <Thumb label="跟随页面" active={props.selected("auto")} bg={FALLBACKS[page()]} onClick={() => props.onPick("auto")}>
          <img src={builtinUrl(page())} alt="" loading="lazy" onLoad={(e) => { e.currentTarget.style.display = ""; }} onError={(e) => { e.currentTarget.style.display = "none"; }} />
        </Thumb>
      )}</Show>
      <For each={PAGES}>{(page) => (
        <Thumb label={PAGE_LABELS[page]} active={props.selected(`builtin:${page}`)} bg={FALLBACKS[page]} onClick={() => props.onPick(`builtin:${page}`)}>
          <img src={builtinUrl(page)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />
        </Thumb>
      )}</For>
      <For each={mediaList()}>{(meta) => (
        <Thumb label={meta.name} active={props.selected(`custom:${meta.id}`)} onClick={() => props.onPick(`custom:${meta.id}`)}>
          <MediaThumb meta={meta} />
        </Thumb>
      )}</For>
    </div>
  );
}

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
const errorText = (e: unknown) => (e instanceof Error ? e.message : "操作失败");

export default function PersonalizePanel() {
  initPersonalize();
  onMount(() => void loadMedia());
  const pageActive = usePageActive();
  const [tab, setTab] = createSignal<Tab>("presets");
  const [previewPage, setPreviewPage] = createSignal<PageId>("home");
  const [replay, setReplay] = createSignal(0);
  const [message, setMessage] = createSignal<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [profileName, setProfileName] = createSignal("");
  const [confirmReset, setConfirmReset] = createSignal(false);
  const ok = (text: string) => setMessage({ text });
  const fail = (text: string) => setMessage({ text, error: true });
  const lite = () => config().perf === "lite";
  const set = <K extends keyof PersonalizeConfig>(k: K) => (v: PersonalizeConfig[K]) => updateConfig({ [k]: v } as Partial<PersonalizeConfig>);

  const currentRef = (): WallpaperRef => config().wallpaperMode === "global" ? config().globalWallpaper : config().pageWallpapers[previewPage()] ?? "auto";
  const pick = (ref: WallpaperRef) => {
    const c = config();
    if (c.wallpaperMode === "global") updateConfig({ globalWallpaper: ref });
    else if (c.wallpaperMode === "slideshow") updateConfig({ slideshow: c.slideshow.includes(ref) ? c.slideshow.filter((r) => r !== ref) : [...c.slideshow, ref] });
    else {
      const next = { ...c.pageWallpapers };
      if (ref === "auto") delete next[previewPage()]; else next[previewPage()] = ref;
      updateConfig({ pageWallpapers: next });
    }
  };

  const upload = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (!files.length) return;
    setBusy(true);
    let added = 0;
    const errors: string[] = [];
    for (const file of files) {
      try {
        const meta = await addMedia(file);
        added++;
        const mode = config().wallpaperMode;
        if (mode === "gradient" || mode === "none") updateConfig({ wallpaperMode: "global" });
        pick(`custom:${meta.id}`);
      } catch (e) { errors.push(`${file.name}：${errorText(e)}`); }
    }
    setBusy(false);
    if (errors.length) fail(errors.join("；")); else ok(`已添加 ${added} 个壁纸`);
  };
  const remove = async (id: string) => {
    try { await removeMedia(id); forgetMedia(id); ok("壁纸已删除"); } catch (e) { fail(errorText(e)); }
  };
  const used = createMemo(() => mediaList().reduce((s, m) => s + m.size, 0));

  const importFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_CHARS) { fail("文件过大，上限为 512 KB"); return; }
    try {
      const result = importConfig(await file.text());
      if (result.ok) ok("配置已导入"); else fail(result.error);
    } catch { fail("无法读取该文件"); }
  };

  return (
    <div class="pz-panel">
      <div class="pz-preview" aria-label="实时预览" role="group">
        <div class="pz-preview__scene" aria-hidden="true"><BackdropScene page={previewPage()} paused={!pageActive()} /></div>
        <For each={[replay()]}>{() => (
          <div class="pz-preview__ui">
            <div class="pz-preview__card">
              <strong>{PAGE_LABELS[previewPage()]}</strong>
              <span>我的世界 · 1.21.4</span>
              <div class="pz-preview__bar"><i /></div>
              <button type="button" class="pz-preview__btn" onClick={() => setReplay((n) => n + 1)}>重播动效</button>
            </div>
            <div class="pz-preview__card pz-preview__card--side"><span>悬停查看效果</span><span class="pz-preview__dots"><i /><i /></span></div>
          </div>
        )}</For>
        <select class="pz-preview__select" aria-label="预览页面" value={previewPage()} onChange={(e) => setPreviewPage(e.currentTarget.value as PageId)}>
          <For each={PAGES}>{(p) => <option value={p} selected={p === previewPage()}>预览：{PAGE_LABELS[p]}</option>}</For>
        </select>
      </div>

      <div class="pz-tabs" role="tablist" aria-label="个性化分类">
        <For each={TABS}>{([id, label]) => (
          <button type="button" role="tab" aria-selected={tab() === id} onClick={() => { setTab(id); setMessage(null); setConfirmReset(false); }}>{label}</button>
        )}</For>
      </div>

      <Show when={message()}>{(m) => <p class="pz-msg" classList={{ "is-error": m().error }} role={m().error ? "alert" : "status"}>{m().text}</p>}</Show>

      <div class="pz-body" role="tabpanel" aria-label={TABS.find(([id]) => id === tab())?.[1]}>
        <Show when={tab() === "presets"}>
          <div class="pz-presets">
            <For each={PRESETS}>{(p) => {
              const v = { ...DEFAULT_CONFIG, ...p.values };
              const page = (v.globalWallpaper.slice(8) || "home") as PageId;
              return (
                <button type="button" class="pz-preset" aria-pressed={config().preset === p.id} onClick={() => { usePreset(p); setReplay((n) => n + 1); }}>
                  <span class="pz-preset__art" style={{ background: v.wallpaperMode === "none" ? "var(--md-surface-container-high, #ccc)" : FALLBACKS[page], filter: `saturate(${v.saturation}) hue-rotate(${v.hue}deg)` }}>
                    <i style={{ background: v.followAccent ? "var(--pz-accent)" : v.accent }} /><i style={{ background: v.accent2 }} />
                  </span>
                  <strong>{p.name}</strong><small>{p.hint}</small>
                </button>
              );
            }}</For>
          </div>
          <p class="pz-note">切换预设会保留字号、密度、各页面自选壁纸和轮播列表。</p>
        </Show>

        <Show when={tab() === "wallpaper"}>
          <Choice label="壁纸模式" value={config().wallpaperMode} onChange={set("wallpaperMode")}
            options={[["page", "按页面"], ["global", "全局统一"], ["slideshow", "轮播"], ["gradient", "纯渐变"], ["none", "关闭"]]} />
          <Show when={config().wallpaperMode === "page"}>
            <Choice label="设置哪个页面" value={previewPage()} onChange={setPreviewPage} options={PAGES.map((p) => [p, PAGE_LABELS[p]] as const)} />
          </Show>
          <Show when={config().wallpaperMode === "slideshow"}><p class="pz-note">点击图片加入或移出轮播，已选 {config().slideshow.length} 张。</p></Show>
          <Show when={["page", "global", "slideshow"].includes(config().wallpaperMode)}>
            <WallpaperPicker auto={config().wallpaperMode === "page" ? previewPage() : undefined} onPick={pick}
              selected={(ref) => (config().wallpaperMode === "slideshow" ? config().slideshow.includes(ref) : currentRef() === ref)} />
          </Show>
          <Show when={config().wallpaperMode === "slideshow"}>
            <div class="pz-grid"><Range k="slideInterval" label="切换间隔" fmt={(v) => `${v} 秒`} /></div>
            <Toggle label="随机顺序" checked={config().slideShuffle} onChange={set("slideShuffle")} />
          </Show>

          <div class="pz-row">
            <label class="pz-btn pz-btn--primary" classList={{ "is-disabled": busy(), "is-busy": busy() }} aria-busy={busy() || undefined}>
              {busy() ? "正在保存…" : "上传图片或视频"}
              <input type="file" class="pz-file" accept={MEDIA_ACCEPT} multiple disabled={busy()} onChange={(e) => void upload(e.currentTarget)} />
            </label>
            <span class="pz-note">图片 ≤ 20 MB，视频 ≤ 150 MB；已用 {mb(used())} / {mb(MEDIA_LIMITS.total)}</span>
          </div>
          <Show when={mediaList().length}>
            <ul class="pz-list">
              <For each={mediaList()}>{(m) => (
                <li><span>{m.name}</span><small>{mb(m.size)}</small><button type="button" class="pz-btn" aria-label={`删除 ${m.name}`} onClick={() => void remove(m.id)}>删除</button></li>
              )}</For>
            </ul>
          </Show>

          <Choice label="填充方式" value={config().fit} onChange={set("fit")} options={[["cover", "裁剪铺满"], ["contain", "完整显示"], ["fill", "拉伸"]]} />
          <div class="pz-grid">
            <Range k="bgBlur" label="背景模糊" fmt={px} disabled={lite()} />
            <Range k="dim" label="压暗" />
            <Range k="brightness" label="亮度" />
            <Range k="saturation" label="饱和度" disabled={lite()} />
            <Range k="hue" label="色相" fmt={(v) => `${v}°`} disabled={lite()} />
            <Range k="vignette" label="暗角" disabled={lite()} />
          </div>
        </Show>

        <Show when={tab() === "effects"}>
          <Choice label="动态特效" value={config().effect} onChange={set("effect")}
            options={[["none", "无"], ["drift", "缓慢漂移"], ["petals", "落花"], ["stars", "星空"], ["snow", "飘雪"], ["fireflies", "萤火"], ["aurora", "极光"]]} />
          <div class="pz-grid">
            <Range k="effectIntensity" label="强度" disabled={config().effect === "none"} />
            <Range k="effectSpeed" label="速度" fmt={times} disabled={config().effect === "none"} />
          </div>
          <Toggle label="游戏运行时暂停特效和视频" checked={config().pauseInGame} onChange={set("pauseInGame")} />
          <p class="pz-note">窗口隐藏时特效会自动暂停。{reducedMotion() ? "当前已启用减少动态效果，特效不会播放。" : ""}{lite() ? "性能优先模式下特效已停用。" : ""}</p>
        </Show>

        <Show when={tab() === "glass"}>
          <Choice label="玻璃质感" value={config().glass} onChange={setGlassMode} options={[["off", "关闭"], ["subtle", "轻薄"], ["frosted", "磨砂"], ["crystal", "水晶"]]} />
          <div class="pz-grid">
            <Range k="glassBlur" label="玻璃模糊" fmt={px} disabled={config().glass === "off" || lite()} />
            <Range k="glassOpacity" label="不透明度" disabled={config().glass === "off" || lite()} />
            <Range k="glassSaturate" label="玻璃饱和度" disabled={config().glass === "off" || lite()} />
            <Range k="glassBorder" label="描边强度" />
            <Range k="radius" label="圆角" fmt={px} />
            <Range k="shadow" label="阴影" />
          </div>
          <Show when={config().perf === "balanced" && config().glassBlur > 28}><p class="pz-note">均衡模式下玻璃模糊最高生效 28px，切换到画质优先可解除限制。</p></Show>
        </Show>

        <Show when={tab() === "look"}>
          <Toggle label="跟随上方的强调色" checked={config().followAccent} onChange={set("followAccent")} />
          <div class="pz-row pz-row--colors">
            <label class="pz-color"><input type="color" value={config().accent} onInput={(e) => updateConfig({ accent: e.currentTarget.value, followAccent: false })} />主强调色</label>
            <label class="pz-color"><input type="color" value={config().accent2} onInput={(e) => updateConfig({ accent2: e.currentTarget.value, followAccent: false })} />辅助色</label>
          </div>
          <p class="pz-note">所选颜色会按浅色或深色主题自动调整明暗，保证可读。</p>
          <div class="pz-grid">
            <Range k="fontScale" label="字号缩放" />
            <Range k="density" label="间距密度" />
          </div>
          <Choice label="字体" value={config().font} onChange={set("font")}
            options={[["default", "默认"], ["yahei", "微软雅黑"], ["dengxian", "等线"], ["song", "宋体"], ["kai", "楷体"], ["round", "圆体"], ["mono", "等宽"]]} />
        </Show>

        <Show when={tab() === "motion"}>
          <Choice label="动画风格" value={config().anim} onChange={(v) => { set("anim")(v); setReplay((n) => n + 1); }}
            options={[["off", "关闭"], ["smooth", "丝滑"], ["pop", "轻缩放"], ["fade", "淡入"]]} />
          <div class="pz-grid"><Range k="animSpeed" label="动画速度" fmt={times} disabled={config().anim === "off"} /></div>
          <Choice label="悬停效果" value={config().hover} onChange={set("hover")} options={[["none", "无"], ["lift", "上浮"], ["glow", "发光"], ["scale", "放大"]]} />
          <Choice label="性能模式" value={config().perf} onChange={set("perf")} options={[["quality", "画质优先"], ["balanced", "均衡"], ["lite", "性能优先"]]} />
          <p class="pz-note">{{ quality: "特效 60 帧，玻璃模糊不设上限。", balanced: "特效 30 帧并减少粒子，玻璃模糊上限 28px。", lite: "停用模糊、滤镜、特效、视频播放和动画，面板改为不透明。" }[config().perf]}</p>
        </Show>

        <Show when={tab() === "manage"}>
          <form class="pz-row" onSubmit={(e) => { e.preventDefault(); const err = saveProfile(profileName()); if (err) fail(err); else { ok(`已保存方案「${profileName().trim()}」`); setProfileName(""); } }}>
            <input class="pz-input" type="text" maxLength={40} placeholder="方案名称" aria-label="方案名称" value={profileName()} onInput={(e) => setProfileName(e.currentTarget.value)} />
            <button type="submit" class="pz-btn pz-btn--primary">保存当前方案</button>
          </form>
          <Show when={profiles().length} fallback={<p class="pz-note">还没有保存的方案。同名保存会覆盖原方案。</p>}>
            <ul class="pz-list">
              <For each={profiles()}>{(p) => (
                <li><span>{p.name}</span>
                  <button type="button" class="pz-btn" onClick={() => { loadProfile(p.id); ok(`已应用「${p.name}」`); }}>应用</button>
                  <button type="button" class="pz-btn" aria-label={`删除方案 ${p.name}`} onClick={() => deleteProfile(p.id)}>删除</button>
                </li>
              )}</For>
            </ul>
          </Show>
          <div class="pz-row">
            <button type="button" class="pz-btn" onClick={() => { downloadText("flu-personalize.json", exportConfig(), "application/json"); ok("配置已导出"); }}>导出 JSON</button>
            <label class="pz-btn">导入 JSON<input type="file" class="pz-file" accept="application/json,.json" onChange={(e) => void importFile(e.currentTarget)} /></label>
            <Show when={confirmReset()} fallback={<button type="button" class="pz-btn" onClick={() => setConfirmReset(true)}>恢复默认</button>}>
              <button type="button" class="pz-btn pz-btn--danger" onClick={() => { resetConfig(); setConfirmReset(false); ok("已恢复默认设置"); }}>确认恢复默认</button>
              <button type="button" class="pz-btn" onClick={() => setConfirmReset(false)}>取消</button>
            </Show>
          </div>
          <p class="pz-note">导出内容包含当前设置和已保存方案，不包含上传的图片和视频。恢复默认会保留方案和已上传的壁纸。</p>
        </Show>
      </div>
    </div>
  );
}
