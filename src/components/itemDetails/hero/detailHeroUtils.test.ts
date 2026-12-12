import type { MediaSourceInfo } from '@jellyfin/sdk/lib/generated-client/models/media-source-info';
import { describe, expect, it, vi } from 'vitest';

import {
    describeVersion,
    getHeroGenres,
    getResumeInfo,
    getSelectableVersions,
    isHeroLayoutItem
} from './detailHeroUtils';

const TICKS_PER_MINUTE = 600_000_000;

describe('isHeroLayoutItem', () => {
    it('uses the hero layout for movies only', () => {
        expect(isHeroLayoutItem({ Type: 'Movie' })).toBe(true);

        for (const type of ['Series', 'Episode', 'Season', 'MusicAlbum', 'Person', 'BoxSet'] as const) {
            expect(isHeroLayoutItem({ Type: type }), `type ${type}`).toBe(false);
        }
    });

    it('handles a missing item', () => {
        expect(isHeroLayoutItem(null)).toBe(false);
        expect(isHeroLayoutItem(undefined)).toBe(false);
    });
});

describe('getHeroGenres', () => {
    it('keeps at most three genres in server order', () => {
        const item = { Genres: ['Action', 'Adventure', 'Sci-Fi', 'Thriller'] };
        expect(getHeroGenres(item)).toEqual(['Action', 'Adventure', 'Sci-Fi']);
    });

    it('skips empty genre names and tolerates missing genres', () => {
        expect(getHeroGenres({ Genres: ['', 'Drama'] })).toEqual(['Drama']);
        expect(getHeroGenres({})).toEqual([]);
    });
});

describe('getResumeInfo', () => {
    it('reports progress and remaining time', () => {
        const info = getResumeInfo(30 * TICKS_PER_MINUTE, 120 * TICKS_PER_MINUTE);
        expect(info).toEqual({ percent: 25, remainingTicks: 90 * TICKS_PER_MINUTE });
    });

    it('returns null when nothing has been watched or the runtime is unknown', () => {
        expect(getResumeInfo(0, 120 * TICKS_PER_MINUTE)).toBeNull();
        expect(getResumeInfo(null, 120 * TICKS_PER_MINUTE)).toBeNull();
        expect(getResumeInfo(30 * TICKS_PER_MINUTE, 0)).toBeNull();
        expect(getResumeInfo(30 * TICKS_PER_MINUTE, undefined)).toBeNull();
    });

    it('clamps a position past the runtime instead of going negative', () => {
        const info = getResumeInfo(130 * TICKS_PER_MINUTE, 120 * TICKS_PER_MINUTE);
        expect(info).toEqual({ percent: 100, remainingTicks: 0 });
    });
});

describe('getSelectableVersions', () => {
    const theatrical: MediaSourceInfo = { Id: 'theatrical', Name: 'Theatrical' };
    const extended: MediaSourceInfo = { Id: 'extended', Name: 'Extended' };

    it('returns every version, default first, when there is a choice', () => {
        const item = { MediaSources: [theatrical, extended] };
        expect(getSelectableVersions(item, true).map(s => s.Id)).toEqual(['theatrical', 'extended']);
    });

    it('offers no choice for a single version', () => {
        expect(getSelectableVersions({ MediaSources: [theatrical] }, true)).toEqual([]);
    });

    it('offers no choice when the client cannot target a media source', () => {
        expect(getSelectableVersions({ MediaSources: [theatrical, extended] }, false)).toEqual([]);
    });

    it('ignores sources without an id and items without sources', () => {
        expect(getSelectableVersions({ MediaSources: [theatrical, { Name: 'broken' }] }, true)).toEqual([]);
        expect(getSelectableVersions({}, true)).toEqual([]);
    });
});

describe('describeVersion', () => {
    const formatters = {
        getResolutionText: vi.fn(() => '4K'),
        formatDuration: vi.fn(() => '2h 14m')
    };

    it('combines resolution and runtime into the detail line', () => {
        const source: MediaSourceInfo = {
            Id: 'extended',
            Name: 'Extended Edition',
            RunTimeTicks: 134 * TICKS_PER_MINUTE,
            MediaStreams: [
                { Type: 'Audio', Index: 1 },
                { Type: 'Video', Index: 0, Width: 3840, Height: 2160 }
            ]
        };

        expect(describeVersion(source, formatters)).toEqual({
            id: 'extended',
            name: 'Extended Edition',
            detail: '4K · 2h 14m'
        });
        expect(formatters.getResolutionText).toHaveBeenCalledWith(source.MediaStreams?.[1]);
        expect(formatters.formatDuration).toHaveBeenCalledWith(134 * TICKS_PER_MINUTE);
    });

    it('leaves the detail empty when nothing distinguishes the version', () => {
        const option = describeVersion({ Id: 'a', Name: 'Theatrical' }, formatters);
        expect(option.detail).toBe('');
    });

    it('omits a resolution the formatter cannot describe', () => {
        const option = describeVersion({
            Id: 'a',
            Name: 'Theatrical',
            RunTimeTicks: TICKS_PER_MINUTE,
            MediaStreams: [{ Type: 'Video' }]
        }, { getResolutionText: () => null, formatDuration: () => '1m' });
        expect(option.detail).toBe('1m');
    });

    it('falls back to the container, then the id, for unnamed versions', () => {
        expect(describeVersion({ Id: 'a', Container: 'mkv' }, formatters).name).toBe('MKV');
        expect(describeVersion({ Id: 'a' }, formatters).name).toBe('a');
    });
});
