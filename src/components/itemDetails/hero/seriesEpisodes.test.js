import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real details page template, so the tests break if the markup and the module drift apart.
// Resolved from the project root: under jsdom, import.meta.url is not a file URL.
const pageHtml = readFileSync(resolve('src/apps/legacy/controllers/itemDetails/index.html'), 'utf8');

vi.mock('components/images/imageLoader', () => ({
    default: { lazyChildren: vi.fn() }
}));

vi.mock('components/listview/listview', () => ({
    default: {
        getListViewHtml: vi.fn(({ items }) => items.map(i => `<div class="listItem" data-id="${i.Id}"></div>`).join(''))
    }
}));

vi.mock('components/layoutManager', () => ({
    default: { mobile: false }
}));

const { default: imageLoader } = await import('components/images/imageLoader');
const { default: listView } = await import('components/listview/listview');
const { default: SeriesEpisodes } = await import('./seriesEpisodes');

const SERIES = { Id: 'series1', Name: 'Severance', Type: 'Series' };
const SEASONS = [
    { Id: 's1', Name: 'Season 1', IndexNumber: 1 },
    { Id: 's2', Name: 'Season <2>', IndexNumber: 2 }
];

function makeApiClient(episodesBySeason = {}) {
    return {
        getCurrentUserId: () => 'user1',
        getEpisodes: vi.fn((seriesId, query) => Promise.resolve({
            Items: episodesBySeason[query.seasonId] ?? []
        }))
    };
}

function deferred() {
    let resolvePromise;
    const promise = new Promise(r => {
        resolvePromise = r;
    });
    return { promise, resolve: resolvePromise };
}

describe('SeriesEpisodes', () => {
    let page;
    let onSeasonMenu;
    let episodes;
    let section;

    function renderedIds() {
        return Array.from(section.querySelectorAll('.detailEpisodesList .listItem')).map(e => e.getAttribute('data-id'));
    }

    beforeEach(() => {
        page = new DOMParser().parseFromString(pageHtml, 'text/html').querySelector('#itemDetailPage');
        document.body.appendChild(page);
        section = page.querySelector('.detailEpisodesSection');
        // emby-playstatebutton is a custom element that is not registered under test.
        section.querySelector('.btnSeasonPlaystate').setItem = vi.fn();
        onSeasonMenu = vi.fn();
        episodes = new SeriesEpisodes(page, { onSeasonMenu });
    });

    afterEach(() => {
        page.remove();
    });

    it('renders the season picker and the selected season\'s episodes', async () => {
        const apiClient = makeApiClient({ s2: [{ Id: 'e21' }, { Id: 'e22' }] });

        await episodes.render(apiClient, SERIES, SEASONS, 's2');

        expect(section.classList.contains('hide')).toBe(false);
        const select = section.querySelector('.detailSeasonSelect');
        expect(Array.from(select.options).map(o => o.textContent)).toEqual(['Season 1', 'Season <2>']);
        expect(select.value).toBe('s2');
        expect(section.querySelector('.detailSeasonSelectContainer').classList.contains('hide')).toBe(false);
        expect(section.querySelector('.detailEpisodesTitle').classList.contains('hide')).toBe(true);

        expect(apiClient.getEpisodes).toHaveBeenCalledWith('series1', expect.objectContaining({ seasonId: 's2', userId: 'user1' }));
        expect(apiClient.getEpisodes.mock.calls[0][1].Fields).toContain('Overview');
        expect(renderedIds()).toEqual(['e21', 'e22']);
        expect(listView.getListViewHtml).toHaveBeenCalledWith(expect.objectContaining({
            imageSize: 'large',
            enableOverview: true,
            action: 'link',
            imagePlayButton: true
        }));
        expect(imageLoader.lazyChildren).toHaveBeenCalledWith(section.querySelector('.detailEpisodesList'));
    });

    it('shows a plain title instead of a picker for a single season', async () => {
        await episodes.render(makeApiClient(), SERIES, [SEASONS[0]], null);

        const title = section.querySelector('.detailEpisodesTitle');
        expect(title.classList.contains('hide')).toBe(false);
        expect(title.textContent).toBe('Season 1');
        expect(section.querySelector('.detailSeasonSelectContainer').classList.contains('hide')).toBe(true);
    });

    it('defaults to the first season and wires the season buttons to it', async () => {
        await episodes.render(makeApiClient(), SERIES, SEASONS, null);

        expect(section.querySelector('.detailSeasonSelect').value).toBe('s1');
        expect(section.querySelector('.btnSeasonPlaystate').setItem).toHaveBeenCalledWith(SEASONS[0]);
        expect(section.querySelector('.btnSeasonPlaystate').classList.contains('hide')).toBe(false);
        expect(section.querySelector('.btnSeasonMore').classList.contains('hide')).toBe(false);
        expect(episodes.getSelectedSeason()).toBe(SEASONS[0]);
    });

    it('switches season when the picker changes', async () => {
        const apiClient = makeApiClient({ s1: [{ Id: 'e11' }], s2: [{ Id: 'e21' }] });
        await episodes.render(apiClient, SERIES, SEASONS, 's1');

        const select = section.querySelector('.detailSeasonSelect');
        select.value = 's2';
        select.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(renderedIds()).toEqual(['e21']));

        expect(episodes.getSelectedSeason()).toBe(SEASONS[1]);
        expect(section.querySelector('.btnSeasonPlaystate').setItem).toHaveBeenLastCalledWith(SEASONS[1]);
    });

    it('ignores a slow response for a season the user already left', async () => {
        const slowSeason1 = deferred();
        const apiClient = {
            getCurrentUserId: () => 'user1',
            getEpisodes: vi.fn((seriesId, query) => (query.seasonId === 's1' ?
                slowSeason1.promise :
                Promise.resolve({ Items: [{ Id: 'e21' }] })))
        };

        const firstLoad = episodes.render(apiClient, SERIES, SEASONS, 's1');
        await episodes.showSeason('s2');
        slowSeason1.resolve({ Items: [{ Id: 'e11' }] });
        await firstLoad;

        expect(renderedIds()).toEqual(['e21']);
    });

    it('opens the season menu for the selected season', async () => {
        await episodes.render(makeApiClient(), SERIES, SEASONS, 's2');

        const moreButton = section.querySelector('.btnSeasonMore');
        moreButton.click();

        expect(onSeasonMenu).toHaveBeenCalledWith(SEASONS[1], moreButton);
    });

    it('does not open the season menu when nothing is selected', () => {
        section.querySelector('.btnSeasonMore').click();
        expect(onSeasonMenu).not.toHaveBeenCalled();
    });

    it('reloads the selected season on refresh', async () => {
        const apiClient = makeApiClient({ s2: [{ Id: 'e21' }] });
        await episodes.render(apiClient, SERIES, SEASONS, 's2');

        await episodes.refresh();

        expect(apiClient.getEpisodes).toHaveBeenCalledTimes(2);
        expect(apiClient.getEpisodes.mock.calls[1][1].seasonId).toBe('s2');
    });

    it('hides itself for a show without seasons', async () => {
        await episodes.render(makeApiClient(), SERIES, [], null);
        expect(section.classList.contains('hide')).toBe(true);
    });

    it('clears and hides, and drops a load still in flight', async () => {
        const pending = deferred();
        const apiClient = { getCurrentUserId: () => 'user1', getEpisodes: vi.fn(() => pending.promise) };

        const load = episodes.render(apiClient, SERIES, SEASONS, 's1');
        episodes.hide();
        pending.resolve({ Items: [{ Id: 'late' }] });
        await load;

        expect(section.classList.contains('hide')).toBe(true);
        expect(renderedIds()).toEqual([]);
        expect(episodes.getSelectedSeason()).toBeNull();
    });

    it('logs and clears the list when episodes fail to load', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const apiClient = { getCurrentUserId: () => 'user1', getEpisodes: vi.fn(() => Promise.reject(new Error('offline'))) };

        await episodes.render(apiClient, SERIES, SEASONS, 's1');

        expect(renderedIds()).toEqual([]);
        expect(consoleError).toHaveBeenCalledWith('[SeriesEpisodes] failed to load episodes for season', 's1', expect.any(Error));
    });
});
