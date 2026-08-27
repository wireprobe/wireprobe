// Excerpt of livewire/livewire v3.8.6 dist/livewire.js — the lines the
// runtime-pin extractors match, verbatim, nothing rewritten.
// Regenerate with: node scripts/runtime-pins/build-fixtures.mjs
    dispatch2(document, "alpine:init");
    dispatch2(document, "alpine:initializing");
    dispatch2(document, "alpine:initialized");
    version: "3.15.12",
  magic("nextTick", () => nextTick);
  magic("dispatch", (el) => dispatch2.bind(dispatch2, el));
  magic("watch", (el, { evaluateLater: evaluateLater2, cleanup: cleanup2 }) => (key, callback) => {
  magic("store", getStores);
  magic("data", (el) => scope(el));
  magic("root", (el) => closestRoot(el));
  magic("refs", (el) => {
  magic("id", (el, { cleanup: cleanup2 }) => (name, key = null) => {
  magic("el", (el) => el);
      trigger2("commit.prepare", { component: this.component });
      let finishTarget = trigger2("commit", {
      trigger2("commit.pooling", { commits: this.commits });
      trigger2("commit.pooled", { pools });
    let finishProfile = trigger2("request.profile", options);
    trigger2("request", {
    await triggerAsync("payload.intercept", { components: components2, assets });
  var aliases = {
    "on": "$on",
    "el": "$el",
    "id": "$id",
    "js": "$js",
    "get": "$get",
    "set": "$set",
    "call": "$call",
    "hook": "$hook",
    "commit": "$commit",
    "watch": "$watch",
    "entangle": "$entangle",
    "dispatch": "$dispatch",
    "dispatchTo": "$dispatchTo",
    "dispatchSelf": "$dispatchSelf",
    "upload": "$upload",
    "uploadMultiple": "$uploadMultiple",
    "removeUpload": "$removeUpload",
    "cancelUpload": "$cancelUpload"
  };
  module_default.magic("wire", (el, { cleanup: cleanup2 }) => {
  wireProperty("$get", (component) => (property, reactive3 = true) => dataGet(reactive3 ? component.reactive : component.ephemeral, property));
  wireProperty("$el", (component) => {
  wireProperty("$id", (component) => {
  wireProperty("$js", (component) => {
  wireProperty("$set", (component) => async (property, value, live = true) => {
  wireProperty("$call", (component) => async (method, ...params) => {
  wireProperty("$entangle", (component) => (name, live = false) => {
  wireProperty("$toggle", (component) => (name, live = true) => {
  wireProperty("$watch", (component) => (path, callback) => {
  wireProperty("$refresh", (component) => component.$wire.$commit);
  wireProperty("$commit", (component) => async () => await requestCommit(component));
  wireProperty("$on", (component) => (...params) => listen2(component, ...params));
  wireProperty("$hook", (component) => (name, callback) => {
  wireProperty("$dispatch", (component) => (...params) => dispatch3(component, ...params));
  wireProperty("$dispatchSelf", (component) => (...params) => dispatchSelf(component, ...params));
  wireProperty("$dispatchTo", () => (...params) => dispatchTo(...params));
  wireProperty("$upload", (component) => (...params) => upload(component, ...params));
  wireProperty("$uploadMultiple", (component) => (...params) => uploadMultiple(component, ...params));
  wireProperty("$removeUpload", (component) => (...params) => removeUpload(component, ...params));
  wireProperty("$cancelUpload", (component) => (...params) => cancelUpload(component, ...params));
  wireProperty("$parent", (component) => {
      trigger2("effects", this, effects);
      trigger2("effect", {
    trigger2("component.init", { component, cleanup: cleanup2 });
    Alpine3.magic("focus", (el) => {
    Alpine3.magic("persist", persist);
    Alpine3.magic("anchor", (el) => {
    trigger2("navigate.request", {
      let prevented = fireEventForOtherLibrariesToHookInto("alpine:navigate", {
          let prevented = fireEventForOtherLibrariesToHookInto("alpine:navigate", {
        fireEventForOtherLibrariesToHookInto("alpine:navigating", {
                fireEventForOtherLibrariesToHookInto("alpine:navigated");
        let prevented = fireEventForOtherLibrariesToHookInto("alpine:navigate", {
      let prevented = fireEventForOtherLibrariesToHookInto("alpine:navigate", {
      fireEventForOtherLibrariesToHookInto("alpine:navigating", {
            fireEventForOtherLibrariesToHookInto("alpine:navigated");
      fireEventForOtherLibrariesToHookInto("alpine:navigated");
    Alpine3.magic("queryString", (el, { interceptor: interceptor2 }) => {
    dispatch(document, "livewire:init");
    dispatch(document, "livewire:initializing");
        trigger2("directive.init", { el, component, directive: directive3, cleanup: (callback) => {
        trigger2("directive.global.init", { el, directive: directive3, cleanup: (callback) => {
        trigger2("element.init", { el, component });
          trigger2("directive.init", { el, component, directive: directive3, cleanup: (callback) => {
        trigger2("directive.global.init", { el, directive: directive3, cleanup: (callback) => {
    dispatch(document, "livewire:initialized");
  module_default.magic("js", (el) => {
    delete effects.html;
    trigger2("morph", { el, toEl: to, component });
        trigger2("morph.updating", { el: el2, toEl, component, skip, childrenOnly, skipChildren });
        trigger2("morph.updated", { el: el2, component });
        trigger2("morph.removing", { el: el2, component, skip });
        trigger2("morph.removed", { el: el2, component });
        trigger2("morph.adding", { el: el2, component });
        trigger2("morph.added", { el: el2 });
    trigger2("morphed", { el, component });
      html = effects.html;
    dispatches.forEach(({ name, params = {}, self = false, to }) => {
        download = effects.download;
      let url = urlObject.createObjectURL(base64toBlob(download.content, download.contentType));
      invisibleLink.download = download.name;
  document.addEventListener("alpine:navigate", (e) => forwardEvent("livewire:navigate", e));
  document.addEventListener("alpine:navigating", (e) => forwardEvent("livewire:navigating", e));
  document.addEventListener("alpine:navigated", (e) => forwardEvent("livewire:navigated", e));
      forceNavigate = effects.redirectUsingNavigate;
    if (!Object.prototype.hasOwnProperty.call(effects, "redirect") || !effects["redirect"])
    let url = effects["redirect"];
  document.addEventListener("alpine:navigating", () => {
  document.addEventListener("livewire:navigated", () => {
            trigger2("stream", streamed);
