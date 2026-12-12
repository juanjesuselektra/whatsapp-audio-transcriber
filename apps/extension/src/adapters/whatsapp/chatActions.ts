import { isCurrentChat, type ChatRow } from "./chatRows";

export type ChatAction = "archive" | "mark-unread" | "mark-read";
export type ChatActionResult = "dispatched" | "already-done";
export type ChatActionRunner = (
  chat: ChatRow,
  action: ChatAction,
  signal: AbortSignal,
) => Promise<ChatActionResult>;

const MENU_SELECTOR = '[role="menu"], [data-animate-dropdown-popup="true"]';
const ITEM_SELECTOR = '[role="menuitem"], [role="button"], li[tabindex]';
const labels: Record<ChatAction, readonly string[]> = {
  archive: [
    "Arquivar conversa",
    "Arquivar",
    "Archive chat",
    "Archive",
    "Archivar chat",
    "Archivar",
  ],
  "mark-unread": [
    "Marcar como não lida",
    "Marcar como não lido",
    "Mark as unread",
    "Marcar como no leído",
    "Marcar como no leída",
  ],
  "mark-read": [
    "Marcar como lida",
    "Marcar como lido",
    "Mark as read",
    "Marcar como leído",
    "Marcar como leída",
  ],
};
const inverseLabels: Record<ChatAction, readonly string[]> = {
  archive: [
    "Desarquivar conversa",
    "Desarquivar",
    "Unarchive chat",
    "Unarchive",
    "Desarchivar chat",
    "Desarchivar",
  ],
  "mark-unread": labels["mark-read"],
  "mark-read": labels["mark-unread"],
};

function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase();
}

function isVisible(element: HTMLElement): boolean {
  for (
    let node: HTMLElement | null = element;
    node;
    node = node.parentElement
  ) {
    const style = getComputedStyle(node);
    if (
      node.hidden ||
      style.display === "none" ||
      style.visibility === "hidden"
    )
      return false;
  }
  return true;
}

function openMenus(): HTMLElement[] {
  const menus = [
    ...document.querySelectorAll<HTMLElement>(MENU_SELECTOR),
  ].filter(isVisible);
  // WhatsApp can nest role=menu inside its animated dropdown container.
  return menus.filter(
    (menu) => !menus.some((other) => other !== menu && menu.contains(other)),
  );
}

function findItem(
  menu: HTMLElement,
  expected: readonly string[],
): HTMLElement | undefined {
  return [...menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR)].find((item) => {
    const label = normalize(
      item.getAttribute("aria-label") ?? item.textContent ?? "",
    );
    return (
      isVisible(item) &&
      item.getAttribute("aria-disabled") !== "true" &&
      !item.hasAttribute("disabled") &&
      expected.some((value) => normalize(value) === label)
    );
  });
}

function openNativeChatMenu(chat: ChatRow): void {
  const icon = chat.row.querySelector(
    '[data-icon="down"], [data-icon="chevron-down"]',
  );
  const trigger = icon?.closest<HTMLElement>('button, [role="button"]');
  if (trigger && !trigger.contains(chat.name)) {
    trigger.click();
    return;
  }
  const target =
    chat.row.querySelector<HTMLElement>('[tabindex="-1"]') ?? chat.name;
  const rect = chat.row.getBoundingClientRect();
  target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      buttons: 2,
      clientX: Math.max(rect.left, rect.right - 24),
      clientY: rect.top + Math.min(24, rect.height / 2),
    }),
  );
}

function concealActionMenu(): {
  claim: (menu: HTMLElement) => void;
  release: () => void;
} {
  const sheet = document.createElement("style");
  sheet.dataset.watChatMenuMask = "";
  sheet.textContent = `
    :root[data-wat-chat-menu-opening] :is(${MENU_SELECTOR}),
    [data-wat-chat-menu-owned] {
      opacity: 0 !important;
      pointer-events: none !important;
      animation: none !important;
      transition: none !important;
    }
  `;
  document.documentElement.append(sheet);
  document.documentElement.dataset.watChatMenuOpening = "";
  let popup: HTMLElement | null = null;
  return {
    claim(menu: HTMLElement) {
      popup =
        menu.closest<HTMLElement>('[data-animate-dropdown-popup="true"]') ??
        menu;
      popup.dataset.watChatMenuOwned = "";
      delete document.documentElement.dataset.watChatMenuOpening;
    },
    release() {
      delete document.documentElement.dataset.watChatMenuOpening;
      if (!popup?.isConnected || !isVisible(popup)) {
        popup?.removeAttribute("data-wat-chat-menu-owned");
        sheet.remove();
        return;
      }
      // Keep the mask through WhatsApp's asynchronous exit, but never trap a
      // later user interaction or leave an unclosable menu invisible.
      function cleanup(): void {
        observer.disconnect();
        clearTimeout(timeout);
        document.removeEventListener("pointerdown", cleanup, true);
        document.removeEventListener("keydown", cleanup, true);
        popup?.removeAttribute("data-wat-chat-menu-owned");
        sheet.remove();
      }
      const observer = new MutationObserver(() => {
        if (!popup?.isConnected || !isVisible(popup)) cleanup();
      });
      const timeout = setTimeout(cleanup, 1_500);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "hidden", "class"],
      });
      document.addEventListener("pointerdown", cleanup, true);
      document.addEventListener("keydown", cleanup, true);
    },
  };
}

/** Serializes access to WhatsApp's single native context menu. */
export function createChatActionRunner(): ChatActionRunner {
  let busy = false;
  return async function runChatAction(
    chat: ChatRow,
    action: ChatAction,
    signal: AbortSignal,
  ): Promise<ChatActionResult> {
    if (busy) throw new Error("Espera a que termine la acción anterior.");
    if (!isCurrentChat(chat) || signal.aborted)
      throw new Error("La conversación ha cambiado. Inténtalo de nuevo.");
    if (openMenus().length)
      throw new Error("Cierra el menú abierto y vuelve a intentarlo.");
    busy = true;
    let ownedMenu: HTMLElement | null = null;
    const controller = new AbortController();
    function abort(): void {
      controller.abort();
    }
    // A different user interaction cancels the pending command rather than
    // accidentally choosing an item from a newly opened menu.
    document.addEventListener("pointerdown", abort, true);
    document.addEventListener("keydown", abort, true);
    document.addEventListener("scroll", abort, true);
    signal.addEventListener("abort", abort, { once: true });
    const mask = concealActionMenu();
    try {
      const menuPromise = waitForMenu(controller.signal);
      openNativeChatMenu(chat);
      ownedMenu = await menuPromise;
      mask.claim(ownedMenu);
      if (controller.signal.aborted || !isCurrentChat(chat)) {
        throw new Error("La conversación ha cambiado. Inténtalo de nuevo.");
      }
      const item = findItem(ownedMenu, labels[action]);
      if (!item) {
        if (findItem(ownedMenu, inverseLabels[action])) return "already-done";
        throw new Error("La acción no está disponible. Usa el menú del chat.");
      }
      item.click();
      // This confirms DOM dispatch, not server-side completion. WhatsApp owns
      // the resulting state, row removal, errors and undo notification.
      return "dispatched";
    } finally {
      if (ownedMenu?.isConnected && isVisible(ownedMenu)) {
        ownedMenu.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
          }),
        );
      }
      controller.abort();
      mask.release();
      signal.removeEventListener("abort", abort);
      document.removeEventListener("pointerdown", abort, true);
      document.removeEventListener("keydown", abort, true);
      document.removeEventListener("scroll", abort, true);
      busy = false;
    }
  };
}

function waitForMenu(signal: AbortSignal): Promise<HTMLElement> {
  return new Promise((resolve, reject) => {
    function finish(menu?: HTMLElement): void {
      observer.disconnect();
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      if (menu) resolve(menu);
      else
        reject(
          new Error("No se ha podido acceder al menú. Usa el menú del chat."),
        );
    }
    function cancel(): void {
      finish();
    }
    const observer = new MutationObserver(() => {
      const menus = openMenus();
      if (menus.length === 1 && menus[0]?.querySelector(ITEM_SELECTOR))
        finish(menus[0]);
    });
    const timeout = setTimeout(cancel, 1_500);
    signal.addEventListener("abort", cancel, { once: true });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "hidden"],
    });
    if (signal.aborted) cancel();
  });
}
