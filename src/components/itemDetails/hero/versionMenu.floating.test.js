import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import VersionMenu from './versionMenu';

const VERSIONS = [
    { id: 'theatrical', name: 'Theatrical', detail: '' },
    { id: 'extended', name: 'Extended', detail: '' }
];
const MENU_WIDTH = 288;
const MENU_HEIGHT = 120;

// jsdom does no layout: give the anchor a position and the menu a size.
function placeAnchor(anchor, { left, top, width = 100, height = 40 }) {
    anchor.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height });
}

describe('VersionMenu floating', () => {
    let card;
    let anchor;
    let menu;

    beforeEach(() => {
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(MENU_WIDTH);
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(MENU_HEIGHT);
        window.innerWidth = 1440;
        window.innerHeight = 900;
        window.scrollX = 0;
        window.scrollY = 0;

        card = document.createElement('div');
        card.innerHTML = '<button class="play">Play</button>';
        document.body.appendChild(card);
        anchor = card.querySelector('.play');
        menu = new VersionMenu();
    });

    afterEach(() => {
        menu.close();
        card.remove();
        vi.restoreAllMocks();
    });

    const element = () => document.querySelector('.detailVersionMenu');

    it('goes on the page body below the anchor, out of reach of a clipping card', () => {
        placeAnchor(anchor, { left: 200, top: 300 });

        menu.open(anchor, VERSIONS, vi.fn(), { floating: true });

        expect(element().parentElement).toBe(document.body);
        expect(element().style.left).toBe('200px');
        expect(element().style.top).toBe('348px');
        expect(element().style.zIndex).toBe('1000');
        expect(menu.isOpenFor(anchor)).toBe(true);
    });

    it('accounts for the page scroll', () => {
        placeAnchor(anchor, { left: 200, top: 300 });
        window.scrollX = 10;
        window.scrollY = 500;

        menu.open(anchor, VERSIONS, vi.fn(), { floating: true });

        expect(element().style.left).toBe('210px');
        expect(element().style.top).toBe('848px');
    });

    it('opens upward when there is no room below, and stays inside the window', () => {
        placeAnchor(anchor, { left: 1400, top: 820 });

        menu.open(anchor, VERSIONS, vi.fn(), { floating: true });

        expect(element().style.top, 'above the anchor').toBe(`${820 - 8 - MENU_HEIGHT}px`);
        expect(element().style.left, 'pulled in from the right edge').toBe(`${1440 - MENU_WIDTH - 8}px`);
    });

    it('is removed from the body on close, and presses on the anchor still reach it', () => {
        placeAnchor(anchor, { left: 200, top: 300 });
        menu.open(anchor, VERSIONS, vi.fn(), { floating: true });

        anchor.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menu.isOpen(), 'the anchor\'s own click decides').toBe(true);

        menu.close();
        expect(element()).toBeNull();
    });

    it('stays inline after the anchor by default', () => {
        menu.open(anchor, VERSIONS, vi.fn());

        expect(anchor.nextElementSibling).toBe(element());
        expect(element().style.top).toBe('');
    });
});
