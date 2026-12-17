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

// Deterministic stand-ins for the clock-based helpers: they report the minutes left to play.
vi.mock('components/mediainfo/mediainfo', () => ({
    default: {
        getEndsAt: vi.fn((item) => (item.MediaType === 'Video' && item.RunTimeTicks ? 'EndsAt' : null)),
        getEndsAtFromPosition: vi.fn((runTimeTicks, positionTicks) => `${(runTimeTicks - (positionTicks || 0)) / 600_000_000}m left`)
    }
}));

vi.mock('utils/dom', () => ({
    default: { getScreenWidth: () => 1920 }
}));

vi.mock('utils/jellyfin-apiclient/backdropImage', () => ({
    getItemBackdropImageUrl: vi.fn(() => 'https://server/backdrop.jpg')
}));

const { default: imageLoader } = await import('components/images/imageLoader');
const { default: mediaInfo } = await import('components/mediainfo/mediainfo');
const { getItemBackdropImageUrl } = await import('utils/jellyfin-apiclient/backdropImage');
const {
    bindDetailHero,
    getHeroLength,
    getHeroPlayState,
    getHeroYear,
    isHeroLayout,
    renderDetailHero,
    getHeroPlayTarget,
    setHeroPlayTarget,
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
            renderDetailHero(page, makeMovie(), apiClient, { logoUrl: 'https://server/logo.png' });

            const logo = page.querySelector('.detailHeroLogo');
            expect(imageLoader.setLazyImage).toHaveBeenCalledWith(logo, 'https://server/logo.png');
            expect(logo.classList.contains('hide')).toBe(false);
            expect(logo.getAttribute('aria-label')).toBe('Arrival');
            expect(page.querySelector('.detailHeroTitle').classList.contains('hide')).toBe(true);
        });

        it('falls back to the text title without a logo', () => {
            renderDetailHero(page, makeMovie({ Name: 'No <Logo>' }), apiClient);

            const title = page.querySelector('.detailHeroTitle');
            expect(title.textContent).toBe('No <Logo>');
            expect(title.classList.contains('hide')).toBe(false);
            expect(page.querySelector('.detailHeroLogo').classList.contains('hide')).toBe(true);
        });

        it('loads the backdrop only for items that have a real backdrop', () => {
            const backdrop = page.querySelector('.detailHeroBackdrop');
            const hero = page.querySelector('.detailHero');

            renderDetailHero(page, makeMovie(), apiClient);
            expect(getItemBackdropImageUrl).toHaveBeenCalledWith(apiClient, expect.objectContaining({ Id: 'movie1' }), { maxWidth: 1920 });
            expect(imageLoader.lazyImage).toHaveBeenCalledWith(backdrop, 'https://server/backdrop.jpg');
            expect(hero.classList.contains('detailHero-noBackdrop')).toBe(false);

            vi.mocked(getItemBackdropImageUrl).mockClear();
            renderDetailHero(page, makeMovie({ BackdropImageTags: [] }), apiClient);
            expect(getItemBackdropImageUrl).not.toHaveBeenCalled();
            expect(hero.classList.contains('detailHero-noBackdrop')).toBe(true);
        });

        it('renders year, rating, runtime and up to three genres', () => {
            renderDetailHero(page, makeMovie(), apiClient);

            const items = Array.from(page.querySelectorAll('.detailHeroMetaItem')).map(e => e.textContent);
            expect(items).toEqual(['2016', 'PG-13', '1h 56m', 'Drama · Mystery · Science Fiction']);
            expect(page.querySelector('.detailHeroRating').textContent).toBe('PG-13');
        });

        it('escapes metadata and hides an empty meta row', () => {
            renderDetailHero(page, makeMovie({ OfficialRating: '<b>R</b>' }), apiClient);
            expect(page.querySelector('.detailHeroRating').textContent).toBe('<b>R</b>');

            renderDetailHero(page, makeMovie({
                ProductionYear: null,
                OfficialRating: null,
                RunTimeTicks: null,
                Genres: []
            }), apiClient);
            expect(page.querySelector('.detailHeroMeta').classList.contains('hide')).toBe(true);
        });

        it('renders a sanitized overview and hides the section without one', () => {
            renderDetailHero(page, makeMovie({ Overview: 'Hello <img src=x onerror="alert(1)"> [link](https://example.com)' }), apiClient);

            const text = page.querySelector('.detailHeroOverviewText');
            expect(text.querySelector('img').hasAttribute('onerror')).toBe(false);
            expect(text.querySelector('a').getAttribute('target')).toBe('_blank');
            expect(text.classList.contains('detailHeroOverviewText-clamped')).toBe(true);
            expect(page.querySelector('.detailHeroOverview').classList.contains('hide')).toBe(false);

            renderDetailHero(page, makeMovie({ Overview: '' }), apiClient);
            expect(page.querySelector('.detailHeroOverview').classList.contains('hide')).toBe(true);
        });

        it('offers "show more" only when the overview overflows', () => {
            const text = page.querySelector('.detailHeroOverviewText');
            const toggle = page.querySelector('.detailHeroOverviewToggle');

            Object.defineProperty(text, 'scrollHeight', { configurable: true, value: 200 });
            Object.defineProperty(text, 'clientHeight', { configurable: true, value: 96 });
            renderDetailHero(page, makeMovie(), apiClient);
            expect(toggle.classList.contains('hide')).toBe(false);

            Object.defineProperty(text, 'scrollHeight', { configurable: true, value: 96 });
            renderDetailHero(page, makeMovie(), apiClient);
            expect(toggle.classList.contains('hide')).toBe(true);
        });
    });

    describe('bindDetailHero', () => {
        it('expands and collapses the overview', () => {
            bindDetailHero(page);
            renderDetailHero(page, makeMovie(), apiClient);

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

    describe('series and episodes', () => {
        function makeSeries(overrides = {}) {
            return {
                Id: 'series1',
                Name: 'Severance',
                Type: 'Series',
                ProductionYear: 2022,
                Status: 'Continuing',
                OfficialRating: 'TV-MA',
                RunTimeTicks: 50 * TICKS_PER_MINUTE,
                ChildCount: 2,
                Genres: ['Drama', 'Mystery'],
                Overview: 'Office workers have their memories split.',
                BackdropImageTags: ['tag1'],
                ...overrides
            };
        }

        function makeEpisode(overrides = {}) {
            return {
                Id: 'episode1',
                Name: 'Good News About Hell',
                Type: 'Episode',
                SeriesId: 'series1',
                SeriesName: 'Severance',
                ParentIndexNumber: 1,
                IndexNumber: 1,
                ProductionYear: 2022,
                RunTimeTicks: 57 * TICKS_PER_MINUTE,
                BackdropImageTags: [],
                ParentBackdropImageTags: ['seriesTag'],
                UserData: { PlaybackPositionTicks: 0 },
                ...overrides
            };
        }

        function metaItems() {
            return Array.from(page.querySelectorAll('.detailHeroMetaItem')).map(e => e.textContent);
        }

        it('shows a season count instead of the per-episode runtime for a show', () => {
            renderDetailHero(page, makeSeries(), apiClient);
            expect(metaItems()).toEqual(['2022', 'TV-MA', '2 TypeOptionPluralSeason', 'Drama · Mystery']);

            renderDetailHero(page, makeSeries({ ChildCount: 1 }), apiClient);
            expect(metaItems()).toContain('1 Season');
        });

        it('shows the year range of an ended show', () => {
            renderDetailHero(page, makeSeries({ Status: 'Ended', EndDate: '2013-05-01T00:00:00Z', ProductionYear: 2008 }), apiClient);
            expect(metaItems()[0]).toBe('2008–2013');
        });

        it('heads an episode with its show and names the episode in the subtitle', () => {
            renderDetailHero(page, makeEpisode(), apiClient, { seriesUrl: '#/details?id=series1' });

            expect(page.querySelector('.detailHeroTitle').textContent).toBe('Severance');
            const subtitle = page.querySelector('.detailHeroSubtitle');
            expect(subtitle.textContent).toBe('S1:E1 · Good News About Hell');
            expect(subtitle.classList.contains('hide')).toBe(false);
            expect(page.querySelector('.detailHeroTitleLink').getAttribute('href')).toBe('#/details?id=series1');
            expect(metaItems()).toEqual(['2022', '57m']);
        });

        it('uses the show backdrop for an episode without its own', () => {
            renderDetailHero(page, makeEpisode(), apiClient);
            expect(getItemBackdropImageUrl).toHaveBeenCalled();
            expect(page.querySelector('.detailHero').classList.contains('detailHero-noBackdrop')).toBe(false);
        });

        it('drops the subtitle and title link for a movie', () => {
            renderDetailHero(page, makeEpisode(), apiClient, { seriesUrl: '#/x' });
            renderDetailHero(page, makeMovie(), apiClient);

            expect(page.querySelector('.detailHeroSubtitle').classList.contains('hide')).toBe(true);
            expect(page.querySelector('.detailHeroTitleLink').hasAttribute('href')).toBe(false);
            expect(page.querySelector('.detailHeroTitle').textContent).toBe('Arrival');
        });
    });

    describe('setHeroPlayTarget', () => {
        function playLabel() {
            return page.querySelector('.detailHeroPlayLabel').textContent;
        }

        function isHidden(selector) {
            return page.querySelector(selector).classList.contains('hide');
        }

        it('shows progress, remaining time and restart for a started movie', () => {
            setHeroPlayTarget(page, makeMovie({
                RunTimeTicks: 120 * TICKS_PER_MINUTE,
                UserData: { PlaybackPositionTicks: 30 * TICKS_PER_MINUTE }
            }));

            const progress = page.querySelector('.detailHeroProgress');
            expect(playLabel()).toBe('ButtonResume');
            expect(page.querySelector('.detailHeroPlayButton').title).toBe('ButtonResume');
            expect(isHidden('.detailHeroProgress')).toBe(false);
            expect(progress.querySelector('.detailHeroProgressFill').style.width).toBe('25%');
            expect(progress.querySelector('.detailHeroProgressText').textContent).toBe('TimeRemainingValue(1h 30m)');
            expect(isHidden('.detailHero .btnReplay')).toBe(false);
        });

        it('hides progress and restart for an unstarted movie', () => {
            setHeroPlayTarget(page, makeMovie());
            expect(playLabel()).toBe('Play');
            expect(isHidden('.detailHeroProgress')).toBe(true);
            expect(isHidden('.detailHero .btnReplay')).toBe(true);

            setHeroPlayTarget(page, makeMovie({ UserData: undefined }));
            expect(isHidden('.detailHeroProgress')).toBe(true);
        });

        it('names the next episode of a show in the label and progress', () => {
            const episode = {
                Id: 'e5',
                Type: 'Episode',
                ParentIndexNumber: 2,
                IndexNumber: 5,
                RunTimeTicks: 40 * TICKS_PER_MINUTE,
                UserData: { PlaybackPositionTicks: 10 * TICKS_PER_MINUTE }
            };

            setHeroPlayTarget(page, episode, { showEpisodeLabel: true });

            expect(getHeroPlayTarget(page)).toBe(episode);
            expect(playLabel()).toBe('ButtonResume S2:E5');
            expect(page.querySelector('.detailHeroProgressText').textContent).toBe('S2:E5 · TimeRemainingValue(30m)');

            episode.UserData = { PlaybackPositionTicks: 0 };
            setHeroPlayTarget(page, episode, { showEpisodeLabel: true });
            expect(playLabel()).toBe('Play S2:E5');
        });

        it('falls back to a plain Play when a show has no next episode', () => {
            setHeroPlayTarget(page, null, { showEpisodeLabel: true });

            expect(getHeroPlayTarget(page)).toBeNull();
            expect(playLabel()).toBe('Play');
            expect(isHidden('.detailHeroProgress')).toBe(true);
            expect(isHidden('.detailHero .btnReplay')).toBe(true);
        });

        it('has no target before one is set', () => {
            expect(getHeroPlayTarget(page)).toBeNull();
        });
    });
    describe('ends at, in the Play button', () => {
        const playButton = () => page.querySelector('.detailHeroPlayButton');
        const time = () => page.querySelector('.detailHeroPlayEndsTime').textContent;
        const isShown = () => playButton().classList.contains('detailHeroPlayButton-endsAt');

        it('gives the end time of a movie, counting from the resume point', () => {
            const movie = makeMovie({ MediaType: 'Video', RunTimeTicks: 120 * TICKS_PER_MINUTE });
            renderDetailHero(page, movie, apiClient);
            setHeroPlayTarget(page, movie);

            expect(isShown()).toBe(true);
            expect(time()).toBe('120m left');

            movie.UserData = { PlaybackPositionTicks: 30 * TICKS_PER_MINUTE };
            setHeroPlayTarget(page, movie);
            expect(time()).toBe('90m left');
        });

        it('stays out of the movie\'s info line', () => {
            const movie = makeMovie({ MediaType: 'Video' });
            renderDetailHero(page, movie, apiClient);
            setHeroPlayTarget(page, movie);

            expect(page.querySelector('.detailHeroMeta').textContent).not.toContain('left');
        });

        it('is left out when there is no end to give', () => {
            const movie = makeMovie({ MediaType: 'Video', RunTimeTicks: undefined });
            renderDetailHero(page, movie, apiClient);
            setHeroPlayTarget(page, movie);

            expect(isShown()).toBe(false);
            expect(time()).toBe('');
        });

        it('is left off a show, whose Play button is about an episode', () => {
            const show = { Id: 's1', Name: 'Halt and Catch Fire', Type: 'Series', ProductionYear: 2014, ChildCount: 4 };
            renderDetailHero(page, show, apiClient);
            setHeroPlayTarget(page, { Id: 'e1', Type: 'Episode', MediaType: 'Video', IndexNumber: 1, RunTimeTicks: 40 * TICKS_PER_MINUTE }, { showEpisodeLabel: true });

            expect(isShown()).toBe(false);
        });

        it('describes the display target, while Play keeps the target', () => {
            const theatrical = makeMovie({ MediaType: 'Video', RunTimeTicks: 109 * TICKS_PER_MINUTE });
            const unratedView = { ...theatrical, RunTimeTicks: 130 * TICKS_PER_MINUTE, UserData: { PlaybackPositionTicks: 34 * TICKS_PER_MINUTE } };
            renderDetailHero(page, theatrical, apiClient);
            setHeroPlayTarget(page, theatrical, { displayTarget: unratedView });

            expect(getHeroPlayTarget(page)).toBe(theatrical);
            expect(time()).toBe('96m left');
            expect(page.querySelector('.detailHeroPlayLabel').textContent).toBe('ButtonResume');
            expect(page.querySelector('.detailHeroProgress').classList.contains('hide')).toBe(false);
        });

        it('also goes on the progress line, which small screens show instead', () => {
            const progress = () => page.querySelector('.detailHeroProgress');
            const lineEndsAt = () => page.querySelector('.detailHeroProgressEndsAt').textContent;
            const movie = makeMovie({ MediaType: 'Video', RunTimeTicks: 120 * TICKS_PER_MINUTE });
            renderDetailHero(page, movie, apiClient);

            setHeroPlayTarget(page, movie);
            expect(lineEndsAt()).toBe('EndsAtValue(120m left)');
            expect(progress().classList.contains('hide'), 'kept for small screens').toBe(false);
            expect(progress().classList.contains('detailHeroProgress-endsOnly'), 'no progress yet').toBe(true);
            expect(page.querySelector('.detailHeroProgressText').textContent).toBe('');

            movie.UserData = { PlaybackPositionTicks: 30 * TICKS_PER_MINUTE };
            setHeroPlayTarget(page, movie);
            expect(lineEndsAt()).toBe('EndsAtValue(90m left)');
            expect(progress().classList.contains('detailHeroProgress-endsOnly')).toBe(false);
            expect(page.querySelector('.detailHeroProgressText').textContent).toMatch(/^TimeRemainingValue\(/);
        });

        it('hides the progress line when there is neither progress nor an end time', () => {
            const movie = makeMovie({ MediaType: 'Video', RunTimeTicks: undefined });
            renderDetailHero(page, movie, apiClient);
            setHeroPlayTarget(page, movie);

            expect(page.querySelector('.detailHeroProgress').classList.contains('hide')).toBe(true);
            expect(page.querySelector('.detailHeroProgressEndsAt').textContent).toBe('');
        });

        it('is worked out afresh when Play is hovered or focused', () => {
            bindDetailHero(page);
            const movie = makeMovie({ MediaType: 'Video' });
            renderDetailHero(page, movie, apiClient);
            setHeroPlayTarget(page, movie);
            mediaInfo.getEndsAtFromPosition.mockClear();

            playButton().dispatchEvent(new Event('pointerenter'));
            playButton().dispatchEvent(new Event('focus'));

            expect(mediaInfo.getEndsAtFromPosition).toHaveBeenCalledTimes(2);
        });
    });
});

describe('getHeroPlayState', () => {
    const episode = {
        Type: 'Episode',
        ParentIndexNumber: 2,
        IndexNumber: 1,
        RunTimeTicks: 43 * TICKS_PER_MINUTE,
        UserData: { PlaybackPositionTicks: 26 * TICKS_PER_MINUTE }
    };

    it('names the episode and its progress for a show', () => {
        const state = getHeroPlayState(episode, true);

        expect(state.title).toBe('ButtonResume');
        expect(state.label).toBe('ButtonResume S2:E1');
        expect(state.canResume).toBe(true);
        expect(state.percent).toBeCloseTo((26 / 43) * 100, 5);
        expect(state.progressText).toMatch(/^S2:E1 · TimeRemainingValue\(/);
    });

    it('leaves the episode out when not asked to name it', () => {
        const state = getHeroPlayState(episode, false);

        expect(state.label).toBe('ButtonResume');
        expect(state.progressText).toMatch(/^TimeRemainingValue\(/);
    });

    it('says Play with no progress for something not started, or no target at all', () => {
        const unstarted = { ...episode, UserData: { PlaybackPositionTicks: 0 } };

        expect(getHeroPlayState(unstarted, true)).toEqual({
            title: 'Play', label: 'Play S2:E1', canResume: false, percent: 0, progressText: ''
        });
        expect(getHeroPlayState(null, true)).toEqual({
            title: 'Play', label: 'Play', canResume: false, percent: 0, progressText: ''
        });
    });
});

describe('getHeroYear and getHeroLength', () => {
    it('gives a show its year span and season count', () => {
        const show = { Type: 'Series', ProductionYear: 2014, EndDate: '2017-10-14T00:00:00Z', Status: 'Ended', ChildCount: 4 };

        expect(getHeroYear(show)).toBe('2014–2017');
        expect(getHeroLength(show)).toBe('4 TypeOptionPluralSeason');
        expect(getHeroLength({ ...show, ChildCount: 1 })).toBe('1 Season');
        expect(getHeroLength({ ...show, ChildCount: 0 })).toBe('');
    });

    it('gives a movie its year and runtime', () => {
        const movie = { Type: 'Movie', ProductionYear: 2008, RunTimeTicks: 109 * TICKS_PER_MINUTE };

        expect(getHeroYear(movie)).toBe('2008');
        expect(getHeroLength(movie)).toBe('1h 49m');
        expect(getHeroYear({ Type: 'Movie' })).toBe('');
        expect(getHeroLength({ Type: 'Movie' })).toBe('');
    });
});
