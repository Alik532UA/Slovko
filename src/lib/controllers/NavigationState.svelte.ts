import { goto } from "$app/navigation";
import { page } from "$app/state";

/**
 * Керує станом UI (модалки, таби) через URL Search Params.
 * Це гарантує, що при оновленні сторінки (F5) стан збережеться.
 */
class NavigationState {
	/** Поточний URL. Читається в момент виклику з обробника події — тобто вже в браузері. */
	private getUrl(): URL {
		return new URL(page.url.href);
	}

	/**
	 * Відкрити глобальну модалку і (опціонально) змінити активний таб.
	 * @param modalId Ідентифікатор модалки (profile, levels, menu, etc.)
	 * @param tabId Ідентифікатор вкладки (stats, friends, etc.)
	 * @param mode Режим відображення (наприклад, для профілю: full, stats, profile)
	 */
	openModal(modalId: string, tabId?: string, mode?: string) {
		const url = new URL(this.getUrl());
		url.searchParams.set("modal", modalId);

		if (tabId) {
			url.searchParams.set("tab", tabId);
		} else {
			url.searchParams.delete("tab");
		}

		if (mode) {
			url.searchParams.set("mode", mode);
		} else {
			url.searchParams.delete("mode");
		}

		goto(url, { reset: false });
	}

	/**
	 * Змінити поточний таб без закриття поточної модалки.
	 * @param tabId Ідентифікатор вкладки
	 * @returns Завершується, коли вкладка вже в `page.url`.
	 */
	setTab(tabId: string): Promise<void> {
		const url = new URL(this.getUrl());
		url.searchParams.set("tab", tabId);
		return goto(url, { reset: false });
	}

	/**
	 * Змінити поточний суб-таб (наприклад для друзів: following/followers/search).
	 * @param subTabId Ідентифікатор суб-вкладки
	 */
	setSubTab(subTabId: string) {
		const url = new URL(this.getUrl());
		url.searchParams.set("subtab", subTabId);
		goto(url, { reset: false });
	}

	/**
	 * Закрити поточну модалку, очистивши її конфігурацію з URL.
	 */
	closeModal() {
		const url = new URL(this.getUrl());
		url.searchParams.delete("modal");
		url.searchParams.delete("tab");
		url.searchParams.delete("mode");
		url.searchParams.delete("subtab");
		goto(url, { reset: false });
	}
}

export const navigationState = new NavigationState();
