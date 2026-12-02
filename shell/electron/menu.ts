// Menus: the right-click menu (cut / copy / paste in a text field, copy on a selection: a verse, an answer;
// nothing elsewhere: app/ui/desktop.ts), and the application menu (none on Linux and Windows; on macOS the
// usual one, which carries copy/paste's keys). As in Tandem's and MedStation's shell/electron/menu.ts.

import { Menu, type MenuItemConstructorOptions } from "electron";

const WORDS = {
  ar: { cut: "قص", copy: "نسخ", paste: "لصق", selectAll: "تحديد الكل" },
  en: { cut: "Cut", copy: "Copy", paste: "Paste", selectAll: "Select all" },
};

export function contextMenu(params: Electron.ContextMenuParams, lang: string): Menu | null {
  const say = lang.startsWith("ar") ? WORDS.ar : WORDS.en;
  const items: MenuItemConstructorOptions[] = [];
  const f = params.editFlags;
  if (params.isEditable) {
    items.push(
      { label: say.cut, role: "cut", enabled: f.canCut },
      { label: say.copy, role: "copy", enabled: f.canCopy },
      { label: say.paste, role: "paste", enabled: f.canPaste },
      { type: "separator" },
      { label: say.selectAll, role: "selectAll", enabled: f.canSelectAll },
    );
  } else if (params.selectionText.trim()) {
    items.push({ label: say.copy, role: "copy" });
  }
  return items.length ? Menu.buildFromTemplate(items) : null;
}

export function appMenu(): Menu | null {
  if (process.platform !== "darwin") return null;
  return Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]);
}
