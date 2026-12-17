import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('components/playback/playbackmanager', () => ({
    playbackManager: {
        play: vi.fn(() => Promise.resolve()),
        canPlay: vi.fn(() => true),
        getSupportedCommands: vi.fn(() => [ 'PlayMediaSource' ])
    }
}));

vi.mock('components/itemHelper', () => ({
    default: { supportsMediaSourceSelection: vi.fn(() => true) }
}));

vi.mock('components/mediainfo/mediainfo', () => ({
    default: { getResolutionText: vi.fn(() => '1080p') }
}));

vi.mock('lib/globalize', () => ({
    default: { translate: vi.fn((key) => key) }
}));

const getItem = vi.fn();
vi.mock('lib/jellyfin-apiclient', () => ({
    ServerConnections: {
        getApiClient: vi.fn(() => ({ getItem, getCurrentUserId: () => 'user-1' }))
    }
}));

const { playbackManager } = await import('components/playback/playbackmanager');
const { default: itemHelper } = await import('components/itemHelper');
const {
    canSelectMediaSource,
    getDefaultVersionItem,
    getNextUpEpisode,
    openVersionChoice,
    playVersion,
    playWithVersionChoice
} = await import('./heroPlayback');

const TICKS_PER_MINUTE = 600_000_000;

function makeMovie(overrides = {}) {
    return {
        Id: 'movie-1',
        ServerId: 'server-1',
        Type: 'Movie',
        MediaType: 'Video',
        RunTimeTicks: 100 * TICKS_PER_MINUTE,
        UserData: { PlaybackPositionTicks: 30 * TICKS_PER_MINUTE },
        MediaSources: [ { Id: 'movie-1', Name: 'Theatrical' } ],
        ...overrides
    };
}

function makeVersionMenu() {
    let openAnchor = null;
    return {
        open: vi.fn((anchor) => {
            openAnchor = anchor;
        }),
        close: vi.fn(() => {
            openAnchor = null;
        }),
        isOpenFor: vi.fn((anchor) => openAnchor === anchor)
    };
}

const playCall = () => playbackManager.play.mock.calls.at(-1)?.[0];

describe('heroPlayback', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('canSelectMediaSource', () => {
        it('needs media sources, a playable item and a player that can pick a source', () => {
            expect(canSelectMediaSource(makeMovie())).toBe(true);
            expect(canSelectMediaSource(makeMovie({ MediaSources: undefined }))).toBe(false);

            playbackManager.getSupportedCommands.mockReturnValueOnce([]);
            expect(canSelectMediaSource(makeMovie())).toBe(false);

            itemHelper.supportsMediaSourceSelection.mockReturnValueOnce(false);
            expect(canSelectMediaSource(makeMovie())).toBe(false);
        });
    });

    describe('getNextUpEpisode', () => {
        it('asks for one episode of the show, with its versions', async () => {
            const apiClient = {
                getCurrentUserId: () => 'user-1',
                getNextUpEpisodes: vi.fn(() => Promise.resolve({ Items: [ { Id: 'ep-1' } ] }))
            };

            await expect(getNextUpEpisode(apiClient, 'series-1')).resolves.toEqual({ Id: 'ep-1' });
            expect(apiClient.getNextUpEpisodes).toHaveBeenCalledWith(expect.objectContaining({
                SeriesId: 'series-1', UserId: 'user-1', Limit: 1, Fields: 'MediaSources,MediaSourceCount'
            }));
        });

        it('resolves to null when there is no next episode', async () => {
            const apiClient = { getCurrentUserId: () => 'user-1', getNextUpEpisodes: () => Promise.resolve({}) };

            await expect(getNextUpEpisode(apiClient, 'series-1')).resolves.toBeNull();
        });
    });

    describe('getDefaultVersionItem', () => {
        const unratedFirst = () => makeMovie({
            MediaSources: [ { Id: 'unrated', Name: 'Unrated' }, { Id: 'movie-1', Name: 'Theatrical' } ]
        });

        it('fetches the default version when it is another item, as Play would play it', async () => {
            const unrated = { Id: 'unrated', RunTimeTicks: 130 * TICKS_PER_MINUTE, UserData: { PlaybackPositionTicks: 34 * TICKS_PER_MINUTE } };
            getItem.mockResolvedValue(unrated);

            await expect(getDefaultVersionItem(unratedFirst())).resolves.toBe(unrated);
            expect(getItem).toHaveBeenCalledWith('user-1', 'unrated');
        });

        it('is null when the item is its own default version', async () => {
            const movie = makeMovie({
                MediaSources: [ { Id: 'movie-1', Name: 'Theatrical' }, { Id: 'unrated', Name: 'Unrated' } ]
            });

            await expect(getDefaultVersionItem(movie)).resolves.toBeNull();
            expect(getItem).not.toHaveBeenCalled();
        });

        it('is null with a single version, or when versions cannot be chosen', async () => {
            await expect(getDefaultVersionItem(makeMovie())).resolves.toBeNull();

            itemHelper.supportsMediaSourceSelection.mockReturnValueOnce(false);
            await expect(getDefaultVersionItem(unratedFirst()), 'Play then plays the item itself').resolves.toBeNull();
            expect(getItem).not.toHaveBeenCalled();
        });
    });

    describe('playVersion', () => {
        it('resumes the item from its saved position, or starts over when not resuming', async () => {
            const movie = makeMovie();

            await playVersion(movie, 'movie-1', true);
            expect(playCall()).toEqual({ items: [ movie ], mediaSourceId: 'movie-1', startPositionTicks: 30 * TICKS_PER_MINUTE });

            await playVersion(movie, 'movie-1', false);
            expect(playCall().startPositionTicks).toBe(0);
        });

        it('resumes an alternate version from that version\'s own progress', async () => {
            getItem.mockResolvedValueOnce({ UserData: { PlaybackPositionTicks: 34 * TICKS_PER_MINUTE } });

            await playVersion(makeMovie(), 'unrated', true);

            expect(getItem).toHaveBeenCalledWith('user-1', 'unrated');
            expect(playCall()).toMatchObject({ mediaSourceId: 'unrated', startPositionTicks: 34 * TICKS_PER_MINUTE });
        });

        it('plays an alternate version from the start when its progress cannot be loaded', async () => {
            getItem.mockRejectedValueOnce(new Error('offline'));

            await playVersion(makeMovie(), 'unrated', true);

            expect(playCall()).toMatchObject({ mediaSourceId: 'unrated', startPositionTicks: 0 });
            expect(console.error).toHaveBeenCalled();
        });
    });

    describe('playWithVersionChoice', () => {
        const twoVersions = () => makeMovie({
            MediaSources: [ { Id: 'movie-1', Name: 'Sex Drive (2008)' }, { Id: 'unrated', Name: 'Unrated' } ]
        });

        it('plays straight away when there is only one version', () => {
            const menu = makeVersionMenu();

            playWithVersionChoice(makeMovie(), document.createElement('button'), menu, true);

            expect(menu.open).not.toHaveBeenCalled();
            // With nothing to choose between, the player picks the source itself.
            expect(playCall()).toEqual({ items: [ expect.objectContaining({ Id: 'movie-1' }) ], mediaSourceId: undefined, startPositionTicks: 30 * TICKS_PER_MINUTE });
        });

        it('opens the menu for several versions, and plays the chosen one', async () => {
            const menu = makeVersionMenu();
            const button = document.createElement('button');

            playWithVersionChoice(twoVersions(), button, menu, false);

            expect(playbackManager.play).not.toHaveBeenCalled();
            const [ anchor, options, onSelect, labels ] = menu.open.mock.calls[0];
            expect(anchor).toBe(button);
            expect(options.map((option) => option.name)).toEqual([ 'Sex Drive (2008)', 'Unrated' ]);
            expect(labels).toEqual({ title: 'HeaderSelectVersion', defaultLabel: 'Default' });

            await onSelect('unrated');
            expect(playCall()).toMatchObject({ mediaSourceId: 'unrated', startPositionTicks: 0 });
        });

        it('plays the default version when the same button is pressed again', () => {
            const menu = makeVersionMenu();
            const button = document.createElement('button');
            const movie = twoVersions();

            playWithVersionChoice(movie, button, menu, false);
            playWithVersionChoice(movie, button, menu, false);

            expect(menu.close).toHaveBeenCalled();
            expect(playCall()).toMatchObject({ mediaSourceId: 'movie-1' });
        });

        it('passes menu options on to the menu', () => {
            const menu = makeVersionMenu();

            playWithVersionChoice(twoVersions(), document.createElement('button'), menu, true, { floating: true });

            expect(menu.open.mock.calls[0][3]).toMatchObject({ floating: true, title: 'HeaderSelectVersion' });
        });

        it('plays the item itself when versions cannot be chosen', () => {
            const menu = makeVersionMenu();
            const series = { Id: 'series-1', Type: 'Series' };

            playWithVersionChoice(series, document.createElement('button'), menu, true);

            expect(playCall()).toEqual({ items: [ series ], mediaSourceId: undefined, startPositionTicks: 0 });
        });
    });

    describe('openVersionChoice', () => {
        it('offers nothing for a single version', () => {
            const menu = makeVersionMenu();

            expect(openVersionChoice(makeMovie(), document.createElement('button'), menu, true)).toBe(false);
            expect(menu.open).not.toHaveBeenCalled();
            expect(playbackManager.play).not.toHaveBeenCalled();
        });

        it('opens the menu without playing, passing extra options to it', () => {
            const menu = makeVersionMenu();
            const movie = makeMovie({ MediaSources: [ { Id: 'movie-1', Name: 'A' }, { Id: 'b', Name: 'B' } ] });

            expect(openVersionChoice(movie, document.createElement('button'), menu, true, { openedByHover: true })).toBe(true);
            expect(menu.open.mock.calls[0][3]).toEqual({ title: 'HeaderSelectVersion', defaultLabel: 'Default', openedByHover: true });
            expect(playbackManager.play).not.toHaveBeenCalled();
        });
    });
});
