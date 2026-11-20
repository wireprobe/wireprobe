/**
 * devtools_page (spec §1.4): registers the Wireprobe panel. All logic lives
 * in the panel itself.
 */

// The tab's icon is the mark in one colour. Firefox shows it beside its own
// one-colour tab icons; the file switches between a dark and a light drawing
// with the DevTools theme. Chrome's tab strip shows no icons.
void browser.devtools.panels.create('Wireprobe', 'icons/devtools-tab.svg', 'panel.html');
