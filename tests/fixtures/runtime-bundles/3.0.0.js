// Excerpt of livewire/livewire v3.0.0 dist/livewire.js — the lines the
// runtime-pin extractors match, verbatim, nothing rewritten.
// Regenerate with: node scripts/runtime-pins/build-fixtures.mjs
      let finishProfile = trigger("request.profile", options);
      trigger("request", {
      trigger("commit.prepare", { component: this.component });
      let finishTarget = trigger("commit", {
    trigger("effects", target, effects);
    dispatch2(document, "alpine:init");
    dispatch2(document, "alpine:initializing");
    dispatch2(document, "alpine:initialized");
    version: "3.13.0",
  magic("nextTick", () => nextTick);
  magic("dispatch", (el) => dispatch2.bind(dispatch2, el));
  magic("watch", (el, { evaluateLater: evaluateLater2, effect: effect3 }) => (key, callback) => {
  magic("store", getStores);
  magic("data", (el) => scope(el));
  magic("root", (el) => closestRoot(el));
  magic("refs", (el) => {
  magic("id", (el) => (name, key = null) => {
  magic("el", (el) => el);
  var aliases = {
    "on": "$on",
    "get": "$get",
    "set": "$set",
    "call": "$call",
    "commit": "$commit",
    "watch": "$watch",
    "entangle": "$entangle",
    "dispatch": "$dispatch",
    "dispatchTo": "$dispatchTo",
    "dispatchSelf": "$dispatchSelf",
    "upload": "$upload",
    "uploadMultiple": "$uploadMultiple",
    "removeUpload": "$removeUpload"
  };
  module_default.magic("wire", (el, { cleanup: cleanup3 }) => {
  wireProperty("$get", (component) => (property, reactive3 = true) => dataGet(reactive3 ? component.reactive : component.ephemeral, property));
  wireProperty("$set", (component) => async (property, value, live = true) => {
  wireProperty("$call", (component) => async (method, ...params) => {
  wireProperty("$entangle", (component) => (name, live = false) => {
  wireProperty("$toggle", (component) => (name) => {
  wireProperty("$watch", (component) => (path, callback) => {
  wireProperty("$refresh", (component) => component.$wire.$commit);
  wireProperty("$commit", (component) => async () => await requestCommit(component));
  wireProperty("$on", (component) => (...params) => listen(component, ...params));
  wireProperty("$dispatch", (component) => (...params) => dispatch3(component, ...params));
  wireProperty("$dispatchSelf", (component) => (...params) => dispatchSelf(component, ...params));
  wireProperty("$dispatchTo", (component) => (...params) => dispatchTo(component, ...params));
  wireProperty("$upload", (component) => (...params) => upload(component, ...params));
  wireProperty("$uploadMultiple", (component) => (...params) => uploadMultiple(component, ...params));
  wireProperty("$removeUpload", (component) => (...params) => removeUpload(component, ...params));
  wireProperty("$parent", (component) => {
    trigger("component.init", { component });
    dispatches.forEach(({ name, params = {}, self = false, to }) => {
    Alpine3.magic("focus", (el) => {
    Alpine3.magic("persist", persist);
        fireEventForOtherLibariesToHookInto("alpine:navigating");
            fireEventForOtherLibariesToHookInto("alpine:navigated");
          fireEventForOtherLibariesToHookInto("alpine:navigated");
      fireEventForOtherLibariesToHookInto("alpine:navigated", true);
    Alpine3.magic("queryString", (el, { interceptor: interceptor2 }) => {
    dispatch(document, "livewire:init");
    dispatch(document, "livewire:initializing");
        trigger("directive.init", { el, component, directive: directive3, cleanup: (callback) => {
        trigger("element.init", { el, component });
          trigger("directive.init", { el, component, directive: directive3, cleanup: (callback) => {
    dispatch(document, "livewire:initialized");
      let download = effects.download;
      let url = urlObject.createObjectURL(base64toBlob(download.content, download.contentType));
      invisibleLink.download = download.name;
  document.addEventListener("alpine:navigated", (e) => {
    document.dispatchEvent(new CustomEvent("livewire:navigated", { bubbles: true }));
  document.addEventListener("alpine:navigating", (e) => {
    document.dispatchEvent(new CustomEvent("livewire:navigating", { bubbles: true }));
    let forceNavigate = effects.redirectUsingNavigate;
    if (!effects["redirect"])
    let url = effects["redirect"];
    trigger("morph", { el, toEl: to, component });
        trigger("morph.updating", { el: el2, toEl, component, skip, childrenOnly });
        trigger("morph.updated", { el: el2, component });
        trigger("morph.removing", { el: el2, component, skip });
        trigger("morph.removed", { el: el2, component });
        trigger("morph.adding", { el: el2, component });
        trigger("morph.added", el2);
    let html = effects.html;
  document.addEventListener("alpine:navigating", () => {
            trigger("stream", streamed);
