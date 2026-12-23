import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models/base-item-kind';
import type { MediaSourceInfo } from '@jellyfin/sdk/lib/generated-client/models/media-source-info';
import type { MediaStream } from '@jellyfin/sdk/lib/generated-client/models/media-stream';

const MAX_HERO_GENRES = 3;

export interface ResumeInfo {
    /** Watched share of the runtime, 0-100. */
    percent: number;
    remainingTicks: number;
}

export interface VersionOption {
    id: string;
    name: string;
    /** Secondary line, e.g. "4K · 2h 14m". Empty when nothing distinguishes the version. */
    detail: string;
}

export interface VersionFormatters {
    getResolutionText: (stream: MediaStream) => string | null | undefined;
    formatDuration: (ticks: number) => string;
}

/** Item types rendered with the streamlined hero layout instead of the classic details layout. */
const HERO_ITEM_TYPES: ReadonlySet<BaseItemKind> = new Set([
    BaseItemKind.Movie,
    BaseItemKind.Series,
    BaseItemKind.Episode
]);

/** The specials season, which should not be picked by default. */
const SPECIALS_SEASON_NUMBER = 0;

export function isHeroLayoutItem(item: BaseItemDto | null | undefined): boolean {
    return !!item?.Type && HERO_ITEM_TYPES.has(item.Type);
}

/**
 * Compact episode position, e.g. "S2:E3" or "S1:E1–2" for a multi-episode file.
 * Empty when the episode has no number.
 */
export function getEpisodeLabel(episode: BaseItemDto): string {
    if (episode.IndexNumber == null) {
        return '';
    }

    let label = `E${episode.IndexNumber}`;
    if (episode.IndexNumberEnd != null && episode.IndexNumberEnd !== episode.IndexNumber) {
        label += `–${episode.IndexNumberEnd}`;
    }

    return episode.ParentIndexNumber == null ? label : `S${episode.ParentIndexNumber}:${label}`;
}

/** "2008" for a running or single-year show, "2008–2013" for one that ended in a later year. */
export function getSeriesYears(series: BaseItemDto): string {
    if (!series.ProductionYear) {
        return '';
    }

    const endYear = series.EndDate ? new Date(series.EndDate).getFullYear() : NaN;
    if (series.Status === 'Ended' && !Number.isNaN(endYear) && endYear > series.ProductionYear) {
        return `${series.ProductionYear}–${endYear}`;
    }

    return String(series.ProductionYear);
}

/**
 * The season shown first: the one requested (e.g. a season link), else the season of the
 * episode the user is up to, else the first regular season, else whatever comes first.
 */
export function pickDefaultSeasonId(
    seasons: BaseItemDto[],
    requestedSeasonId?: string | null,
    nextUpEpisode?: BaseItemDto | null
): string | null {
    const hasSeason = (id: string | null | undefined) => !!id && seasons.some(season => season.Id === id);

    if (hasSeason(requestedSeasonId)) {
        return requestedSeasonId ?? null;
    }

    if (hasSeason(nextUpEpisode?.SeasonId)) {
        return nextUpEpisode?.SeasonId ?? null;
    }

    const firstRegular = seasons.find(season => season.IndexNumber !== SPECIALS_SEASON_NUMBER);
    return firstRegular?.Id ?? seasons[0]?.Id ?? null;
}

export function getHeroGenres(item: BaseItemDto): string[] {
    return (item.Genres ?? []).filter(Boolean).slice(0, MAX_HERO_GENRES);
}

export function getResumeInfo(
    positionTicks: number | null | undefined,
    runTimeTicks: number | null | undefined
): ResumeInfo | null {
    if (!positionTicks || positionTicks <= 0 || !runTimeTicks || runTimeTicks <= 0) {
        return null;
    }

    const watchedTicks = Math.min(positionTicks, runTimeTicks);

    return {
        percent: (watchedTicks / runTimeTicks) * 100,
        remainingTicks: runTimeTicks - watchedTicks
    };
}

/**
 * The versions a user should be asked to pick between. Empty unless the client can
 * target a specific media source and there is an actual choice to make.
 * The first entry is the default version: the item's own, then the rest in the server's order.
 * The server's order alone is no default to rely on: it can change between visits.
 */
export function getSelectableVersions(item: BaseItemDto, canSelectMediaSource: boolean): MediaSourceInfo[] {
    if (!canSelectMediaSource) {
        return [];
    }

    const sources = (item.MediaSources ?? []).filter(source => source.Id);
    if (sources.length < 2) {
        return [];
    }

    const own = sources.filter(source => source.Id === item.Id);
    return [...own, ...sources.filter(source => source.Id !== item.Id)];
}

export function describeVersion(source: MediaSourceInfo, formatters: VersionFormatters): VersionOption {
    const detailParts: string[] = [];
    const videoStream = source.MediaStreams?.find(stream => stream.Type === 'Video');
    const resolutionText = videoStream ? formatters.getResolutionText(videoStream) : null;

    if (resolutionText) {
        detailParts.push(resolutionText);
    }

    if (source.RunTimeTicks) {
        detailParts.push(formatters.formatDuration(source.RunTimeTicks));
    }

    return {
        id: source.Id ?? '',
        name: source.Name || source.Container?.toUpperCase() || source.Id || '',
        detail: detailParts.join(' · ')
    };
}

export interface PlayLabel {
    /** The verb alone ("Resume"/"Play"), for tooltips. */
    title: string
    /** With the episode named when asked: "Resume S2:E3". */
    label: string
}

/**
 * What a Play button for this target says. Shared by the details page hero and the cards'
 * hover Play so both word it the same way.
 */
export function getPlayLabel(
    target: BaseItemDto | null | undefined,
    showEpisodeLabel: boolean,
    translate: (key: string) => string
): PlayLabel {
    const episodeLabel = target && showEpisodeLabel ? getEpisodeLabel(target) : '';
    const resumeInfo = target ? getResumeInfo(target.UserData?.PlaybackPositionTicks, target.RunTimeTicks) : null;
    const title = translate(resumeInfo ? 'ButtonResume' : 'Play');

    return { title, label: episodeLabel ? `${title} ${episodeLabel}` : title };
}
