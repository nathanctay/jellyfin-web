import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real details page template, so the tests break if the markup and the renderer drift apart.
// Resolved from the project root: under jsdom, import.meta.url is not a file URL.
const pageHtml = readFileSync(resolve('src/apps/legacy/controllers/itemDetails/index.html'), 'utf8');

vi.mock('components/images/imageLoader', () => ({
    default: {
        lazyImage: vi.fn(),
        setLazyImage: vi.fn()
    }
}));

vi.mock('lib/globalize', () => ({
    default: {
        translate: vi.fn((key, ...args) => (args.length ? `${key}(${args.join(',')})` : key)),
        getCurrentDateTimeLocale: () => 'en-US'
    }
}));

vi.mock('utils/dom', () => ({
    default: { getScreenWidth: () => 1920 }
}));

vi.mock('utils/jellyfin-apiclient/backdropImage', () => ({
    getItemBackdropImageUrl: vi.fn(() => 'https://server/backdrop.jpg')
}));

const { default: imageLoader } = await import('components/images/imageLoader');
const { getItemBackdropImageUrl } = await import('utils/jellyfin-apiclient/backdropImage');
const {
    bindDetailHero,
    isHeroLayout,
    renderDetailHero,
    renderHeroProgress,
    setHeroLayout
} = await import('./detailHero');

const TICKS_PER_MINUTE = 600_000_000;
const apiClient = { name: 'apiClient' };

function makeMovie(overrides = {}) {
    return {
        Id: 'movie1',
        Name: 'Arrival',
        Type: 'Movie',
        ProductionYear: 2016,
        OfficialRating: 'PG-13',
        RunTimeTicks: 116 * TICKS_PER_MINUTE,
        Genres: ['Drama', 'Mystery', 'Science Fiction', 'Thriller'],
        Overview: 'A linguist works with the military to communicate with alien lifeforms.',
        BackdropImageTags: ['tag1'],
        UserData: { PlaybackPositionTicks: 0 },
        ...overrides
    };
}

describe('detailHero', () => {
    let page;

    beforeEach(() => {
        vi.stubGlobal('requestAnimationFrame', (callback) => callback());
        page = new DOMParser().parseFromString(pageHtml, 'text/html').querySelector('#itemDetailPage');
        document.body.appendChild(page);
    });

    afterEach(() => {
        page.remove();
        vi.unstubAllGlobals();
    });

    describe('setHeroLayout', () => {
        it('toggles the page class and the hero container together', () => {
            const hero = page.querySelector('.detailHero');

            setHeroLayout(page, true);
            expect(isHeroLayout(page)).toBe(true);
            expect(hero.classList.contains('hide')).toBe(false);

            setHeroLayout(page, false);
            expect(isHeroLayout(page)).toBe(false);
            expect(hero.classList.contains('hide')).toBe(true);
        });
    });

    describe('renderDetailHero', () => {
        it('shows the logo instead of the text title when one exists', () => {
            renderDetailHero(page, makeMovie(), apiClient, 'https://server/logo.png');

            const logo = page.querySelector('.detailHeroLogo');
            expect(imageLoader.setLazyImage).toHaveBeenCalledWith(logo, 'https://server/logo.png');
            expect(logo.classList.contains('hide')).toBe(false);
            expect(logo.getAttribute('aria-label')).toBe('Arrival');
            expect(page.querySelector('.detailHeroTitle').classList.contains('hide')).toBe(true);
        });

        it('falls back to the text title without a logo', () => {
            renderDetailHero(page, makeMovie({ Name: 'No <Logo>' }), apiClient, null);

            const title = page.querySelector('.detailHeroTitle');
            expect(title.textContent).toBe('No <Logo>');
            expect(title.classList.contains('hide')).toBe(false);
            expect(page.querySelector('.detailHeroLogo').classList.contains('hide')).toBe(true);
        });

        it('loads the backdrop only for items that have a real backdrop', () => {
            const backdrop = page.querySelector('.detailHeroBackdrop');
            const hero = page.querySelector('.detailHero');

            renderDetailHero(page, makeMovie(), apiClient, null);
            expect(getItemBackdropImageUrl).toHaveBeenCalledWith(apiClient, expect.objectContaining({ Id: 'movie1' }), { maxWidth: 1920 });
            expect(imageLoader.lazyImage).toHaveBeenCalledWith(backdrop, 'https://server/backdrop.jpg');
            expect(hero.classList.contains('detailHero-noBackdrop')).toBe(false);

            vi.mocked(getItemBackdropImageUrl).mockClear();
            renderDetailHero(page, makeMovie({ BackdropImageTags: [] }), apiClient, null);
            expect(getItemBackdropImageUrl).not.toHaveBeenCalled();
            expect(hero.classList.contains('detailHero-noBackdrop')).toBe(true);
        });

        it('renders year, rating, runtime and up to three genres', () => {
            renderDetailHero(page, makeMovie(), apiClient, null);

            const items = Array.from(page.querySelectorAll('.detailHeroMetaItem')).map(e => e.textContent);
            expect(items).toEqual(['2016', 'PG-13', '1h 56m', 'Drama · Mystery · Science Fiction']);
            expect(page.querySelector('.detailHeroRating').textContent).toBe('PG-13');
        });

        it('escapes metadata and hides an empty meta row', () => {
            renderDetailHero(page, makeMovie({ OfficialRating: '<b>R</b>' }), apiClient, null);
            expect(page.querySelector('.detailHeroRating').textContent).toBe('<b>R</b>');

            renderDetailHero(page, makeMovie({
                ProductionYear: null,
                OfficialRating: null,
                RunTimeTicks: null,
                Genres: []
            }), apiClient, null);
            expect(page.querySelector('.detailHeroMeta').classList.contains('hide')).toBe(true);
        });

        it('renders a sanitized overview and hides the section without one', () => {
            renderDetailHero(page, makeMovie({ Overview: 'Hello <img src=x onerror="alert(1)"> [link](https://example.com)' }), apiClient, null);

            const text = page.querySelector('.detailHeroOverviewText');
            expect(text.querySelector('img').hasAttribute('onerror')).toBe(false);
            expect(text.querySelector('a').getAttribute('target')).toBe('_blank');
            expect(text.classList.contains('detailHeroOverviewText-clamped')).toBe(true);
            expect(page.querySelector('.detailHeroOverview').classList.contains('hide')).toBe(false);

            renderDetailHero(page, makeMovie({ Overview: '' }), apiClient, null);
            expect(page.querySelector('.detailHeroOverview').classList.contains('hide')).toBe(true);
        });

        it('offers "show more" only when the overview overflows', () => {
            const text = page.querySelector('.detailHeroOverviewText');
            const toggle = page.querySelector('.detailHeroOverviewToggle');

            Object.defineProperty(text, 'scrollHeight', { configurable: true, value: 200 });
            Object.defineProperty(text, 'clientHeight', { configurable: true, value: 96 });
            renderDetailHero(page, makeMovie(), apiClient, null);
            expect(toggle.classList.contains('hide')).toBe(false);

            Object.defineProperty(text, 'scrollHeight', { configurable: true, value: 96 });
            renderDetailHero(page, makeMovie(), apiClient, null);
            expect(toggle.classList.contains('hide')).toBe(true);
        });
    });

    describe('bindDetailHero', () => {
        it('expands and collapses the overview', () => {
            bindDetailHero(page);
            renderDetailHero(page, makeMovie(), apiClient, null);

            const text = page.querySelector('.detailHeroOverviewText');
            const toggle = page.querySelector('.detailHeroOverviewToggle');

            toggle.click();
            expect(text.classList.contains('detailHeroOverviewText-clamped')).toBe(false);
            expect(toggle.textContent).toBe('ShowLess');

            toggle.click();
            expect(text.classList.contains('detailHeroOverviewText-clamped')).toBe(true);
            expect(toggle.textContent).toBe('ShowMore');
        });
    });

    describe('renderHeroProgress', () => {
        it('shows the progress bar and remaining time for a started movie', () => {
            renderHeroProgress(page, makeMovie({
                RunTimeTicks: 120 * TICKS_PER_MINUTE,
                UserData: { PlaybackPositionTicks: 30 * TICKS_PER_MINUTE }
            }));

            const progress = page.querySelector('.detailHeroProgress');
            expect(progress.classList.contains('hide')).toBe(false);
            expect(progress.querySelector('.detailHeroProgressFill').style.width).toBe('25%');
            expect(progress.querySelector('.detailHeroProgressText').textContent).toBe('TimeRemainingValue(1h 30m)');
        });

        it('hides the progress bar for an unstarted movie', () => {
            renderHeroProgress(page, makeMovie());
            expect(page.querySelector('.detailHeroProgress').classList.contains('hide')).toBe(true);

            renderHeroProgress(page, makeMovie({ UserData: undefined }));
            expect(page.querySelector('.detailHeroProgress').classList.contains('hide')).toBe(true);
        });
    });
});
