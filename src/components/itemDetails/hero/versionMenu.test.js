import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import VersionMenu from './versionMenu';

const VERSIONS = [
    { id: 'theatrical', name: 'Theatrical', detail: '1080p · 2h 1m' },
    { id: 'extended', name: 'Extended <Cut>', detail: '' },
    { id: 'imax', name: 'IMAX', detail: '4K' }
];

function getOptions(container) {
    return Array.from(container.querySelectorAll('.detailVersionMenuItem'));
}

function pressKey(key) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(event);
    return event;
}

describe('VersionMenu', () => {
    let container;
    let playButton;
    let otherButton;
    let menu;

    beforeEach(() => {
        container = document.createElement('div');
        container.innerHTML = '<button class="play">Play</button><button class="other">Other</button>';
        document.body.appendChild(container);
        playButton = container.querySelector('.play');
        otherButton = container.querySelector('.other');
        menu = new VersionMenu();
    });

    afterEach(() => {
        menu.close();
        container.remove();
    });

    it('renders every version after the anchor with the default marked', () => {
        menu.open(playButton, VERSIONS, vi.fn(), { title: 'Choose a version', defaultLabel: 'Default' });

        const element = playButton.nextElementSibling;
        expect(element.classList.contains('detailVersionMenu')).toBe(true);
        expect(element.getAttribute('role')).toBe('menu');
        expect(element.querySelector('.detailVersionMenuTitle').textContent).toBe('Choose a version');

        const options = getOptions(container);
        expect(options.map(o => o.getAttribute('data-id'))).toEqual(['theatrical', 'extended', 'imax']);
        expect(options[0].querySelector('.detailVersionMenuBadge').textContent).toBe('Default');
        expect(options[1].querySelector('.detailVersionMenuBadge')).toBeNull();
        expect(options[1].querySelector('.detailVersionMenuDetail')).toBeNull();
        expect(playButton.getAttribute('aria-expanded')).toBe('true');
    });

    it('escapes version names', () => {
        menu.open(playButton, VERSIONS, vi.fn());

        const name = getOptions(container)[1].querySelector('.detailVersionMenuName');
        expect(name.textContent).toBe('Extended <Cut>');
        expect(name.querySelector('cut')).toBeNull();
    });

    it('focuses the default version on open', () => {
        menu.open(playButton, VERSIONS, vi.fn());
        expect(document.activeElement).toBe(getOptions(container)[0]);
    });

    it('closes and reports the chosen version', () => {
        const onSelect = vi.fn();
        menu.open(playButton, VERSIONS, onSelect);

        getOptions(container)[2].click();

        expect(onSelect).toHaveBeenCalledWith('imax');
        expect(menu.isOpen()).toBe(false);
        expect(container.querySelector('.detailVersionMenu')).toBeNull();
        expect(playButton.getAttribute('aria-expanded')).toBe('false');
    });

    it('tracks which anchor it is open for', () => {
        expect(menu.isOpenFor(playButton)).toBe(false);
        menu.open(playButton, VERSIONS, vi.fn());
        expect(menu.isOpenFor(playButton)).toBe(true);
        expect(menu.isOpenFor(otherButton)).toBe(false);
    });

    it('replaces an open menu when reopened for another anchor', () => {
        menu.open(playButton, VERSIONS, vi.fn());
        menu.open(otherButton, VERSIONS, vi.fn());

        expect(container.querySelectorAll('.detailVersionMenu')).toHaveLength(1);
        expect(menu.isOpenFor(otherButton)).toBe(true);
        expect(playButton.getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on a press outside, but leaves presses on the anchor to its click handler', () => {
        menu.open(playButton, VERSIONS, vi.fn());

        playButton.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menu.isOpen()).toBe(true);

        getOptions(container)[0].dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menu.isOpen()).toBe(true);

        otherButton.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menu.isOpen()).toBe(false);
    });

    it.each(['Escape', 'Backspace', 'BrowserBack', 'GoBack'])('closes on %s, returns focus and swallows the key', (key) => {
        const pageListener = vi.fn();
        document.addEventListener('keydown', pageListener);
        menu.open(playButton, VERSIONS, vi.fn());

        const event = pressKey(key);

        expect(menu.isOpen()).toBe(false);
        expect(event.defaultPrevented).toBe(true);
        expect(pageListener).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(playButton);
        document.removeEventListener('keydown', pageListener);
    });

    it('cycles focus with the arrow keys without letting them escape', () => {
        const pageListener = vi.fn();
        document.addEventListener('keydown', pageListener);
        menu.open(playButton, VERSIONS, vi.fn());
        const options = getOptions(container);

        pressKey('ArrowDown');
        expect(document.activeElement).toBe(options[1]);
        pressKey('ArrowDown');
        pressKey('ArrowDown');
        expect(document.activeElement).toBe(options[0]);
        pressKey('ArrowUp');
        expect(document.activeElement).toBe(options[2]);
        expect(pageListener).not.toHaveBeenCalled();
        document.removeEventListener('keydown', pageListener);
    });

    it('stops listening to the document once closed', () => {
        menu.open(playButton, VERSIONS, vi.fn());
        menu.close();

        const pageListener = vi.fn();
        document.addEventListener('keydown', pageListener);
        playButton.focus();
        pressKey('Escape');

        expect(pageListener).toHaveBeenCalledTimes(1);
        document.removeEventListener('keydown', pageListener);
    });

    it('treats closing a closed menu as a no-op', () => {
        expect(() => menu.close()).not.toThrow();
    });

    it('reports opening and closing to onOpenChange, whichever way it closes', () => {
        const onOpenChange = vi.fn();
        const watched = new VersionMenu({ onOpenChange });

        watched.close();
        expect(onOpenChange, 'closing a closed menu reports nothing').not.toHaveBeenCalled();

        watched.open(playButton, VERSIONS, vi.fn());
        expect(onOpenChange.mock.calls).toEqual([ [ true ] ]);

        pressKey('Escape');
        expect(onOpenChange.mock.calls).toEqual([ [ true ], [ false ] ]);

        watched.open(playButton, VERSIONS, vi.fn());
        getOptions(container)[1].click();
        expect(onOpenChange.mock.calls, `calls: ${JSON.stringify(onOpenChange.mock.calls)}`)
            .toEqual([ [ true ], [ false ], [ true ], [ false ] ]);
    });
});
