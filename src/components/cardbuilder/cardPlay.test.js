import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('components/itemDetails/hero/heroPlayback', () => ({
    getNextUpEpisode: vi.fn(),
    playWithVersionChoice: vi.fn()
}));

vi.mock('components/itemDetails/hero/versionMenu', () => ({
    default: vi.fn(function () {
        this.close = vi.fn();
    })
}));

vi.mock('components/playback/playbackmanager', () => ({ playbackManager: {} }));

vi.mock('lib/globalize', () => ({
    default: { translate: vi.fn((key, ...args) => (args.length ? `${key}(${args.join(', ')})` : key)) }
}));

vi.mock('scripts/datetime', () => ({
    default: { getDisplayDuration: vi.fn((ticks) => `${Math.round(ticks / 600_000_000)}m`) }
}));

const getItem = vi.fn();
vi.mock('lib/jellyfin-apiclient', () => ({
    ServerConnections: {
        getApiClient: vi.fn(() => ({ getItem, getCurrentUserId: () => 'user-1' }))
    }
}));

const playbackStopHandlers = [];
vi.mock('utils/events', () => ({
    default: {
        on: vi.fn((_target, name, handler) => {
            if (name === 'playbackstop') playbackStopHandlers.push(handler);
        })
    }
}));

const { getNextUpEpisode, playWithVersionChoice } = await import('components/itemDetails/hero/heroPlayback');
const { default: globalize } = await import('lib/globalize');
const { getCardPlayButtonHtml, getEpisodeCaption, playFromCard, NEXT_UP_CACHE_MS } = await import('./cardPlay');

const TICKS_PER_MINUTE = 600_000_000;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeCard(type, id = `${type}-1`, buttonOptions) {
    const card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('data-type', type);
    card.setAttribute('data-id', id);
    card.setAttribute('data-serverid', 'server-1');
    card.innerHTML = '<div class="cardOverlayContainer">'
        + getCardPlayButtonHtml({ Id: id, Type: type }, buttonOptions)
        + '</div>';
    document.body.appendChild(card);
    return card;
}

function hover(element, pointerType = 'mouse') {
    const event = new Event('pointerover', { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    element.dispatchEvent(event);
}

describe('cardPlay', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        // Each test starts with nothing cached.
        for (const handler of playbackStopHandlers) handler();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    describe('getCardPlayButtonHtml', () => {
        function render(item, options) {
            const container = document.createElement('div');
            container.innerHTML = getCardPlayButtonHtml(item, options);
            return container.querySelector('button');
        }

        it('is a round Resume button saying how much is left, for a started movie', () => {
            const button = render({
                Type: 'Movie',
                RunTimeTicks: 100 * TICKS_PER_MINUTE,
                UserData: { PlaybackPositionTicks: 30 * TICKS_PER_MINUTE }
            });

            expect(button.getAttribute('data-action')).toBe('resume');
            expect(button.classList.contains('itemAction')).toBe(true);
            expect(button.title).toBe('ButtonResume');
            expect(button.querySelector('.cardPlayButtonIcon')).not.toBeNull();
            expect(button.querySelector('.cardPlayButtonLabel').textContent, 'no verb without an episode to name').toBe('');
            expect(button.querySelector('.cardPlayButtonDetail').textContent).toBe('TimeRemainingValue(70m)');
        });

        it('is titled Play, with no caption, for something not started', () => {
            const button = render({ Type: 'Episode', RunTimeTicks: 1 });

            expect(button.title).toBe('Play');
            expect(button.querySelector('.cardPlayButtonCaption').textContent).toBe('');
        });

        it('leaves the caption out when asked', () => {
            const button = render({ Type: 'Movie', RunTimeTicks: 10, UserData: { PlaybackPositionTicks: 5 } }, { caption: false });

            expect(button.querySelector('.cardPlayButtonIcon')).not.toBeNull();
            expect(button.querySelector('.cardPlayButtonCaption')).toBeNull();
        });

        it('escapes the caption', () => {
            vi.mocked(globalize.translate).mockImplementationOnce(() => '<b>x</b>');
            const button = render({ Type: 'Movie', RunTimeTicks: 10, UserData: { PlaybackPositionTicks: 5 } });

            expect(button.querySelector('.cardPlayButtonDetail').textContent).toBe('<b>x</b>');
        });

        it('gives a show an empty caption, filled in on hover', () => {
            const button = render({ Type: 'Series', UserData: { PlaybackPositionTicks: 5 } });

            expect(button.title).toBe('Play');
            expect(button.querySelector('.cardPlayButtonCaption').textContent).toBe('');
        });
    });

    describe('getEpisodeCaption', () => {
        it('names a started episode and how much of it is left', () => {
            expect(getEpisodeCaption({
                ParentIndexNumber: 2, IndexNumber: 1, RunTimeTicks: 43 * TICKS_PER_MINUTE,
                UserData: { PlaybackPositionTicks: 26 * TICKS_PER_MINUTE }
            })).toEqual({ title: 'ButtonResume', label: 'ButtonResume S2:E1', detail: 'TimeRemainingValue(17m)' });
        });

        it('names an unstarted episode, with nothing left to report', () => {
            expect(getEpisodeCaption({ ParentIndexNumber: 3, IndexNumber: 1, RunTimeTicks: 60 * TICKS_PER_MINUTE }))
                .toEqual({ title: 'Play', label: 'Play S3:E1', detail: '' });
        });
    });

    describe('playFromCard', () => {
        it('plays a show\'s next episode, offering versions in a floating menu', async () => {
            const episode = { Id: 'ep-1', Type: 'Episode' };
            getNextUpEpisode.mockResolvedValue(episode);
            const card = makeCard('Series');
            const button = card.querySelector('button');
            const playAsBefore = vi.fn();

            expect(playFromCard(card, button, playAsBefore)).toBe(true);
            await flush();

            expect(getNextUpEpisode).toHaveBeenCalledWith(expect.anything(), 'Series-1');
            const [ target, anchor, menu, resume, options ] = playWithVersionChoice.mock.calls[0];
            expect(target).toBe(episode);
            expect(anchor).toBe(button);
            expect(menu.close, 'a version menu instance').toBeTypeOf('function');
            expect(resume).toBe(true);
            expect(options).toEqual({ floating: true });
            expect(playAsBefore).not.toHaveBeenCalled();
        });

        it('starts a show with no next episode the ordinary way', async () => {
            getNextUpEpisode.mockResolvedValue(null);
            const playAsBefore = vi.fn();

            playFromCard(makeCard('Series', 'finished-show'), null, playAsBefore);
            await flush();

            expect(playAsBefore).toHaveBeenCalledTimes(1);
            expect(playWithVersionChoice).not.toHaveBeenCalled();
        });

        it('fetches a movie fresh, for its versions and resume point', async () => {
            const movie = { Id: 'Movie-1', MediaSources: [] };
            getItem.mockResolvedValue(movie);

            playFromCard(makeCard('Movie'), null, vi.fn());
            await flush();

            expect(getItem).toHaveBeenCalledWith('user-1', 'Movie-1');
            expect(playWithVersionChoice.mock.calls[0][0]).toBe(movie);
        });

        it('falls back to the ordinary play when the lookup fails', async () => {
            getItem.mockRejectedValue(new Error('offline'));
            const playAsBefore = vi.fn();

            playFromCard(makeCard('Episode'), null, playAsBefore);
            await flush();

            expect(playAsBefore).toHaveBeenCalledTimes(1);
            expect(console.error).toHaveBeenCalled();
        });

        it('leaves other types to the ordinary play', () => {
            expect(playFromCard(makeCard('MusicAlbum'), null, vi.fn())).toBe(false);
            expect(playFromCard(makeCard('BoxSet'), null, vi.fn())).toBe(false);
            expect(getItem).not.toHaveBeenCalled();
        });
    });

    describe('show captions on hover', () => {
        const label = (card) => card.querySelector('.cardPlayButtonLabel').textContent;
        const detail = (card) => card.querySelector('.cardPlayButtonDetail').textContent;

        it('names the next episode once, and reuses the lookup for Play', async () => {
            getNextUpEpisode.mockResolvedValue({
                Id: 'ep', Type: 'Episode', ParentIndexNumber: 2, IndexNumber: 1, RunTimeTicks: 43 * TICKS_PER_MINUTE,
                UserData: { PlaybackPositionTicks: 26 * TICKS_PER_MINUTE }
            });
            const card = makeCard('Series', 'hacf');

            hover(card.querySelector('.cardOverlayContainer'));
            hover(card);
            await flush();

            expect(label(card)).toBe('ButtonResume S2:E1');
            expect(detail(card)).toBe('TimeRemainingValue(17m)');
            expect(card.querySelector('button').title).toBe('ButtonResume');

            playFromCard(card, card.querySelector('button'), vi.fn());
            await flush();
            expect(getNextUpEpisode, 'one lookup for the label and the Play').toHaveBeenCalledTimes(1);
        });

        it('ignores touch, and cards that are not shows', async () => {
            const show = makeCard('Series', 'touched');
            const movie = makeCard('Movie');

            hover(show, 'touch');
            hover(movie);
            await flush();

            expect(getNextUpEpisode).not.toHaveBeenCalled();
            expect(label(show)).toBe('');
        });

        it('looks nothing up for a show whose card has no caption', async () => {
            const card = makeCard('Series', 'captionless', { caption: false });

            hover(card);
            await flush();

            expect(card.querySelector('.cardPlayButton')).not.toBeNull();
            expect(getNextUpEpisode).not.toHaveBeenCalled();
        });

        it('leaves the caption empty for a show with no next episode', async () => {
            getNextUpEpisode.mockResolvedValue(null);
            const card = makeCard('Series', 'finished');

            hover(card);
            await flush();

            expect(label(card)).toBe('');
            expect(detail(card)).toBe('');
            expect(card.querySelector('button').title).toBe('Play');
        });

        it('looks again after a failure, after the cache expires, and after playback stops', async () => {
            vi.useFakeTimers({ toFake: [ 'Date' ] });
            getNextUpEpisode.mockRejectedValueOnce(new Error('offline'));
            getNextUpEpisode.mockResolvedValue(null);
            const card = makeCard('Series', 'retry');

            hover(card);
            await flush();
            hover(card);
            await flush();
            expect(getNextUpEpisode, 'retried after the failure').toHaveBeenCalledTimes(2);

            hover(card);
            await flush();
            expect(getNextUpEpisode, 'labelled cards are not looked up again').toHaveBeenCalledTimes(2);

            vi.setSystemTime(Date.now() + NEXT_UP_CACHE_MS + 1);
            playFromCard(card, null, vi.fn());
            await flush();
            expect(getNextUpEpisode, 'expired cache is refreshed').toHaveBeenCalledTimes(3);

            for (const handler of playbackStopHandlers) handler();
            hover(card);
            await flush();
            expect(getNextUpEpisode, 'labels are redone after playback').toHaveBeenCalledTimes(4);
        });
    });
});
