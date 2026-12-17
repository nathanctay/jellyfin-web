import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { describe, expect, it } from 'vitest';

import { getContinueWatchingStatus, mergeContinueWatching } from './continueWatchingUtils';

const TICKS_PER_MINUTE = 600_000_000;

const movie = (id: string, extra: Partial<BaseItemDto> = {}): BaseItemDto => ({ Id: id, Type: 'Movie', ...extra });
const episode = (id: string, seriesId: string, extra: Partial<BaseItemDto> = {}): BaseItemDto => (
    { Id: id, Type: 'Episode', SeriesId: seriesId, ...extra }
);
const ids = (items: BaseItemDto[]) => items.map((item) => item.Id);

describe('mergeContinueWatching', () => {
    it('puts in-progress items first, in server order, then next-up episodes', () => {
        const resume = [ movie('obsession'), episode('hacf-s2e1', 'hacf') ];
        const nextUp = [ episode('office-s3e4', 'office'), episode('lost-s1e2', 'lost') ];

        expect(ids(mergeContinueWatching(resume, nextUp, 24)))
            .toEqual([ 'obsession', 'hacf-s2e1', 'office-s3e4', 'lost-s1e2' ]);
    });

    it('drops the next-up card for a show that already has an in-progress episode', () => {
        const resume = [ episode('hacf-s2e1', 'hacf') ];
        const nextUp = [ episode('hacf-s2e2', 'hacf'), episode('lost-s1e2', 'lost') ];

        const merged = mergeContinueWatching(resume, nextUp, 24);

        expect(ids(merged), `merged: ${JSON.stringify(ids(merged))}`).toEqual([ 'hacf-s2e1', 'lost-s1e2' ]);
    });

    it('drops items that appear in both lists and duplicate shows within next-up', () => {
        const resume = [ episode('hacf-s2e1', 'hacf') ];
        const nextUp = [ episode('hacf-s2e1', 'hacf'), episode('lost-s1e2', 'lost'), episode('lost-s1e3', 'lost') ];

        expect(ids(mergeContinueWatching(resume, nextUp, 24))).toEqual([ 'hacf-s2e1', 'lost-s1e2' ]);
    });

    it('keeps several in-progress episodes of the same show', () => {
        const resume = [ episode('hacf-s2e1', 'hacf'), episode('hacf-s1e4', 'hacf') ];

        expect(ids(mergeContinueWatching(resume, [], 24))).toEqual([ 'hacf-s2e1', 'hacf-s1e4' ]);
    });

    it('caps the row at the limit, cutting next-up before in-progress items', () => {
        const resume = [ movie('a'), movie('b') ];
        const nextUp = [ episode('c', 's1'), episode('d', 's2') ];

        expect(ids(mergeContinueWatching(resume, nextUp, 3))).toEqual([ 'a', 'b', 'c' ]);
        expect(mergeContinueWatching(resume, nextUp, 0)).toEqual([]);
        expect(mergeContinueWatching(resume, nextUp, -1)).toEqual([]);
    });

    it('skips items without an id and handles empty lists', () => {
        expect(ids(mergeContinueWatching([ { Type: 'Movie' }, movie('a') ], [ { Type: 'Episode' } ], 24))).toEqual([ 'a' ]);
        expect(mergeContinueWatching([], [], 24)).toEqual([]);
    });
});

describe('getContinueWatchingStatus', () => {
    const formatters = {
        formatDuration: (ticks: number) => `${Math.round(ticks / TICKS_PER_MINUTE)}m`,
        translate: (key: string, ...args: string[]) => (args.length ? `${key}(${args.join(',')})` : key)
    };

    it('shows the time left for something in progress', () => {
        const item = episode('e', 's', {
            RunTimeTicks: 43 * TICKS_PER_MINUTE,
            UserData: { Key: 'k', PlaybackPositionTicks: 26 * TICKS_PER_MINUTE }
        });

        expect(getContinueWatchingStatus(item, formatters)).toBe('TimeRemainingValue(17m)');
    });

    it('shows time left for movies as well', () => {
        const item = movie('m', { RunTimeTicks: 100 * TICKS_PER_MINUTE, UserData: { Key: 'k', PlaybackPositionTicks: 40 * TICKS_PER_MINUTE } });

        expect(getContinueWatchingStatus(item, formatters)).toBe('TimeRemainingValue(60m)');
    });

    it('labels an unstarted episode as next up', () => {
        const item = episode('e', 's', { RunTimeTicks: 43 * TICKS_PER_MINUTE, UserData: { Key: 'k', PlaybackPositionTicks: 0 } });

        expect(getContinueWatchingStatus(item, formatters)).toBe('NextUp');
    });

    it('leaves the line empty when there is nothing useful to say', () => {
        expect(getContinueWatchingStatus(movie('m'), formatters)).toBe('');
        expect(getContinueWatchingStatus(movie('m', { UserData: { Key: 'k', PlaybackPositionTicks: 5 } }), formatters)).toBe('');
    });
});
