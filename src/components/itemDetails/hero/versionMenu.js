import escapeHtml from 'escape-html';

/** Keys that dismiss the menu. TV remotes and gamepads report "back" as one of the latter. */
const DISMISS_KEYS = new Set(['Escape', 'Backspace', 'BrowserBack', 'GoBack']);

/**
 * Inline, non-modal dropdown listing the versions of an item, anchored below a button.
 * Non-modal on purpose: pressing the anchor again while the menu is open must reach
 * the anchor's own click handler (which plays the default version).
 */
export default class VersionMenu {
    /**
     * @param {{onOpenChange?: (open: boolean) => void}} [options]
     *   onOpenChange: told when the menu opens or closes, e.g. to pause a carousel meanwhile.
     */
    constructor(options = {}) {
        this.onOpenChange = options.onOpenChange;
        this.menu = null;
        this.anchor = null;
        this.onDocumentPointerDown = this.onDocumentPointerDown.bind(this);
        this.onDocumentKeyDown = this.onDocumentKeyDown.bind(this);
    }

    isOpen() {
        return this.menu !== null;
    }

    isOpenFor(anchor) {
        return this.isOpen() && this.anchor === anchor;
    }

    /**
     * @param {HTMLElement} anchor - Button the menu belongs to. Its offset parent positions the menu.
     * @param {Array<{id: string, name: string, detail: string}>} versions - Options, default first.
     * @param {(versionId: string) => void} onSelect - Called after the menu closes.
     * @param {{title?: string, defaultLabel?: string}} [labels]
     */
    open(anchor, versions, onSelect, labels = {}) {
        this.close();

        const menu = document.createElement('div');
        menu.className = 'detailVersionMenu';
        menu.setAttribute('role', 'menu');
        menu.innerHTML = getMenuHtml(versions, labels);
        menu.style.left = anchor.offsetLeft + 'px';

        menu.addEventListener('click', (e) => {
            const option = e.target.closest('.detailVersionMenuItem');
            if (!option) {
                return;
            }

            const versionId = option.getAttribute('data-id');
            this.close();
            onSelect(versionId);
        });

        anchor.insertAdjacentElement('afterend', menu);
        anchor.setAttribute('aria-expanded', 'true');

        this.menu = menu;
        this.anchor = anchor;

        document.addEventListener('pointerdown', this.onDocumentPointerDown, true);
        document.addEventListener('keydown', this.onDocumentKeyDown, true);

        menu.querySelector('.detailVersionMenuItem')?.focus();
        this.onOpenChange?.(true);
    }

    close() {
        if (!this.menu) {
            return;
        }

        document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
        document.removeEventListener('keydown', this.onDocumentKeyDown, true);

        this.menu.remove();
        this.anchor.setAttribute('aria-expanded', 'false');
        this.menu = null;
        this.anchor = null;
        this.onOpenChange?.(false);
    }

    onDocumentPointerDown(e) {
        // Presses on the anchor are left to its click handler.
        if (this.menu.contains(e.target) || this.anchor.contains(e.target)) {
            return;
        }

        this.close();
    }

    onDocumentKeyDown(e) {
        if (DISMISS_KEYS.has(e.key)) {
            const anchor = this.anchor;
            e.preventDefault();
            e.stopPropagation();
            this.close();
            anchor.focus();
            return;
        }

        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            // Handled here so spatial navigation cannot move focus out of the open menu.
            e.preventDefault();
            e.stopPropagation();
            this.moveFocus(e.key === 'ArrowDown' ? 1 : -1);
        }
    }

    moveFocus(step) {
        const options = Array.from(this.menu.querySelectorAll('.detailVersionMenuItem'));
        const currentIndex = options.indexOf(document.activeElement);
        const nextIndex = currentIndex === -1 ?
            0 :
            (currentIndex + step + options.length) % options.length;
        options[nextIndex].focus();
    }
}

function getMenuHtml(versions, labels) {
    const titleHtml = labels.title ?
        `<div class="detailVersionMenuTitle">${escapeHtml(labels.title)}</div>` :
        '';

    const optionsHtml = versions.map((version, index) => {
        const badgeHtml = index === 0 && labels.defaultLabel ?
            `<span class="detailVersionMenuBadge">${escapeHtml(labels.defaultLabel)}</span>` :
            '';
        const detailHtml = version.detail ?
            `<span class="detailVersionMenuDetail">${escapeHtml(version.detail)}</span>` :
            '';

        return `<button type="button" role="menuitem" class="detailVersionMenuItem" data-id="${escapeHtml(version.id)}">`
            + `<span class="detailVersionMenuName">${escapeHtml(version.name)}${badgeHtml}</span>`
            + detailHtml
            + '</button>';
    }).join('');

    return titleHtml + optionsHtml;
}
