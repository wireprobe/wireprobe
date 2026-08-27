// Excerpt of livewire/livewire v4.4.2 dist/livewire.js — the lines the
// runtime-pin extractors match, verbatim, nothing rewritten.
// Regenerate with: node scripts/runtime-pins/build-fixtures.mjs
    dispatch2(document, "alpine:init");
    dispatch2(document, "alpine:initializing");
    dispatch2(document, "alpine:initialized");
    version: "3.16.3",
  magic("nextTick", () => nextTick);
  magic("dispatch", (el) => dispatch2.bind(dispatch2, el));
  magic("watch", (el, { evaluateLater: evaluateLater2, cleanup }) => (key, callback) => {
  magic("store", getStores);
  magic("data", (el) => scope(el));
  magic("root", (el) => closestRoot(el));
  magic("refs", (el) => {
  magic("id", (el, { cleanup }) => (name, key = null) => {
  magic("el", (el) => el);
      trigger2("request", {
      trigger2("commit", {
  function interceptRequest(callback) {
    return interceptRequest(({ request, ...rest }) => {
              trigger2("stream", json);
          await triggerAsync("payload.intercept", responseJson);
    trigger2("navigate.request", {
  registerLegacyEventSupport(interceptRequest, interceptMessage);
  var aliases = {
    "on": "$on",
    "el": "$el",
    "id": "$id",
    "js": "$js",
    "get": "$get",
    "set": "$set",
    "refs": "$refs",
    "call": "$call",
    "hook": "$hook",
    "watch": "$watch",
    "dirty": "$dirty",
    "effect": "$effect",
    "commit": "$commit",
    "errors": "$errors",
    "island": "$island",
    "upload": "$upload",
    "entangle": "$entangle",
    "dispatch": "$dispatch",
    "intercept": "$intercept",
    "interceptAction": "$interceptAction",
    "interceptMessage": "$interceptMessage",
    "interceptRequest": "$interceptRequest",
    "dispatchTo": "$dispatchTo",
    "dispatchSelf": "$dispatchSelf",
    "dispatchEl": "$dispatchEl",
    "dispatchRef": "$dispatchRef",
    "removeUpload": "$removeUpload",
    "cancelUpload": "$cancelUpload",
    "uploadMultiple": "$uploadMultiple"
  };
  module_default.magic("wire", (el, { cleanup }) => {
  wireProperty("$get", (component) => (property, reactive3 = true) => dataGet(reactive3 ? component.reactive : component.ephemeral, property));
  wireProperty("$el", (component) => {
  wireProperty("$id", (component) => {
  wireProperty("$js", (component) => {
  wireProperty("$set", (component) => async (property, value, live = true) => {
  wireProperty("$refs", (component) => {
  wireProperty("$dirty", (component) => (property) => {
  wireProperty("$intercept", (component) => (actionNameOrCallback, maybeCallback) => {
  wireProperty("$interceptAction", (component) => (actionNameOrCallback, maybeCallback) => {
  wireProperty("$interceptMessage", (component) => (actionNameOrCallback, maybeCallback) => {
  wireProperty("$interceptRequest", (component) => (actionNameOrCallback, maybeCallback) => {
  wireProperty("$errors", (component) => getErrorsObject(component));
  wireProperty("$call", (component) => async (method, ...params) => {
  wireProperty("$island", (component) => (name, options = {}) => {
  wireProperty("$entangle", (component) => (name, live = false) => {
  wireProperty("$toggle", (component) => (name, live = true) => {
  wireProperty("$watch", (component) => (path, callback) => {
  wireProperty("$effect", (component) => (callback) => {
  wireProperty("$refresh", (component) => () => {
  wireProperty("$commit", (component) => () => {
  wireProperty("$on", (component) => (...params) => listen2(component, ...params));
  wireProperty("$hook", (component) => (name, callback) => {
  wireProperty("$dispatch", (component) => (...params) => dispatch3(component, ...params));
  wireProperty("$dispatchSelf", (component) => (...params) => dispatchSelf(component, ...params));
  wireProperty("$dispatchTo", () => (...params) => dispatchTo(...params));
  wireProperty("$dispatchEl", (component) => (...params) => dispatchEl(component, ...params));
  wireProperty("$dispatchRef", (component) => (...params) => dispatchRef(component, ...params));
  wireProperty("$upload", (component) => (...params) => upload(component, ...params));
  wireProperty("$uploadMultiple", (component) => (...params) => uploadMultiple(component, ...params));
  wireProperty("$removeUpload", (component) => (...params) => removeUpload(component, ...params));
  wireProperty("$cancelUpload", (component) => (...params) => cancelUpload(component, ...params));
  wireProperty("$parent", (component) => {
      trigger2("effects", this, effects);
      trigger2("effect", {
    trigger2("component.init", { component, cleanup });
    trigger2("component.initialized", { component });
    Alpine3.magic("focus", (el) => {
    Alpine3.magic("persist", persist);
    Alpine3.magic("anchor", (el) => {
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
    trigger2("morphed", { el, component });
    trigger2("island.morph", { startNode, endNode, component });
    trigger2("island.morphed", { startNode, endNode, component });
        trigger2("morph.updating", { el, toEl, component, skip, childrenOnly, skipChildren, skipUntil });
        trigger2("morph.updated", { el, component });
        trigger2("morph.removing", { el, component, skip });
        trigger2("morph.removed", { el, component });
        trigger2("morph.adding", { el, component });
        trigger2("morph.added", { el });
          html = payload.effects.html;
    dispatches.forEach(({ name, params = {}, self = false, component: componentName, ref, el }) => {
        download = effects.download;
        base64toBlob(download.content, download.contentType)
      invisibleLink.download = download.name;
  document.addEventListener("livewire:initialized", () => {
  document.addEventListener("alpine:navigate", (e) => forwardEvent("livewire:navigate", e));
  document.addEventListener("alpine:navigating", (e) => forwardEvent("livewire:navigating", e));
  document.addEventListener("alpine:navigated", (e) => forwardEvent("livewire:navigated", e));
      forceNavigate = effects.redirectUsingNavigate;
    if (!Object.prototype.hasOwnProperty.call(effects, "redirect") || !effects["redirect"])
    request.invokeOnRedirect({ url: effects["redirect"], preventDefault: () => preventDefault = true });
    let url = effects["redirect"];
  document.addEventListener("livewire:navigated", () => {
  document.addEventListener("alpine:navigating", () => {
  document.addEventListener("livewire:navigated", () => {
    interceptRequest: (callback) => interceptRequest(callback),
