import type { MediaSourceInfo } from '@jellyfin/sdk/lib/generated-client/models/media-source-info';
import { describe, expect, it, vi } from 'vitest';

import {
    describeVersion,
    getEpisodeLabel,
    getHeroGenres,
    getPlayLabel,
    getResumeInfo,
    getSelectableVersions,
    getSeriesYears,
    isHeroLayoutItem,
    pickDefaultSeasonId
} from './detailHeroUtils';

const TICKS_PER_MINUTE = 600_000_000;

describe('isHeroLayoutItem', () => {
    it('uses the hero layout for movies, shows and episodes', () => {
        for (const type of ['Movie', 'Series', 'Episode'] as const) {
            expect(isHeroLayoutItem({ Type: type }), `type ${type}`).toBe(true);
        }
    });

    it('keeps the classic layout for everything else, including seasons', () => {
        for (const type of ['Season', 'MusicAlbum', 'Audio', 'Person', 'BoxSet', 'Playlist'] as const) {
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

    it('puts the item\'s own version first, as the default, keeping the server\'s order for the rest', () => {
        const unrated: MediaSourceInfo = { Id: 'unrated', Name: 'Unrated' };
        const item = { Id: 'theatrical', MediaSources: [unrated, extended, theatrical] };
        expect(getSelectableVersions(item, true).map(s => s.Id)).toEqual(['theatrical', 'unrated', 'extended']);
    });

    it('keeps the server\'s order when none of the versions is the item\'s own', () => {
        const item = { Id: 'other', MediaSources: [extended, theatrical] };
        expect(getSelectableVersions(item, true).map(s => s.Id)).toEqual(['extended', 'theatrical']);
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

describe('getEpisodeLabel', () => {
    it('formats season and episode', () => {
        expect(getEpisodeLabel({ ParentIndexNumber: 2, IndexNumber: 3 })).toBe('S2:E3');
    });

    it('formats a multi-episode file as a range', () => {
        expect(getEpisodeLabel({ ParentIndexNumber: 1, IndexNumber: 1, IndexNumberEnd: 2 })).toBe('S1:E1–2');
        expect(getEpisodeLabel({ ParentIndexNumber: 1, IndexNumber: 4, IndexNumberEnd: 4 })).toBe('S1:E4');
    });

    it('handles specials and missing numbers', () => {
        expect(getEpisodeLabel({ ParentIndexNumber: 0, IndexNumber: 1 })).toBe('S0:E1');
        expect(getEpisodeLabel({ IndexNumber: 7 })).toBe('E7');
        expect(getEpisodeLabel({ ParentIndexNumber: 1 })).toBe('');
    });
});

describe('getSeriesYears', () => {
    it('shows the start year of a running show', () => {
        expect(getSeriesYears({ ProductionYear: 2019, Status: 'Continuing' })).toBe('2019');
    });

    it('shows a range for a show that ended in a later year', () => {
        expect(getSeriesYears({ ProductionYear: 2008, Status: 'Ended', EndDate: '2013-09-29T00:00:00Z' })).toBe('2008–2013');
    });

    it('shows one year for a show that ended the year it started, or with no end date', () => {
        expect(getSeriesYears({ ProductionYear: 2020, Status: 'Ended', EndDate: '2020-11-01T00:00:00Z' })).toBe('2020');
        expect(getSeriesYears({ ProductionYear: 2020, Status: 'Ended' })).toBe('2020');
    });

    it('is empty without a start year', () => {
        expect(getSeriesYears({ Status: 'Ended', EndDate: '2013-09-29T00:00:00Z' })).toBe('');
    });
});

describe('pickDefaultSeasonId', () => {
    const seasons = [
        { Id: 'specials', IndexNumber: 0 },
        { Id: 's1', IndexNumber: 1 },
        { Id: 's2', IndexNumber: 2 }
    ];

    it('prefers the requested season', () => {
        expect(pickDefaultSeasonId(seasons, 's2', { SeasonId: 's1' })).toBe('s2');
    });

    it('falls back to the season of the next episode', () => {
        expect(pickDefaultSeasonId(seasons, null, { SeasonId: 's2' })).toBe('s2');
        expect(pickDefaultSeasonId(seasons, 'gone', { SeasonId: 's2' })).toBe('s2');
    });

    it('otherwise skips specials for the first regular season', () => {
        expect(pickDefaultSeasonId(seasons)).toBe('s1');
        expect(pickDefaultSeasonId(seasons, null, { SeasonId: 'unknown' })).toBe('s1');
    });

    it('uses specials when they are all there is, and null for no seasons', () => {
        expect(pickDefaultSeasonId([{ Id: 'specials', IndexNumber: 0 }])).toBe('specials');
        expect(pickDefaultSeasonId([])).toBeNull();
    });
});

describe('getPlayLabel', () => {
    const translate = (key: string) => key;
    const episode = { Type: 'Episode' as const, ParentIndexNumber: 2, IndexNumber: 1, RunTimeTicks: 43 * TICKS_PER_MINUTE };

    it('says Resume, with the episode named when asked, when there is a position', () => {
        const started = { ...episode, UserData: { Key: 'k', PlaybackPositionTicks: 26 * TICKS_PER_MINUTE } };

        expect(getPlayLabel(started, true, translate)).toEqual({ title: 'ButtonResume', label: 'ButtonResume S2:E1' });
        expect(getPlayLabel(started, false, translate)).toEqual({ title: 'ButtonResume', label: 'ButtonResume' });
    });

    it('says Play for something not started, or no target at all', () => {
        expect(getPlayLabel({ ...episode, UserData: { Key: 'k', PlaybackPositionTicks: 0 } }, true, translate))
            .toEqual({ title: 'Play', label: 'Play S2:E1' });
        expect(getPlayLabel(null, true, translate)).toEqual({ title: 'Play', label: 'Play' });
    });
});
