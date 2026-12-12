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
export function isHeroLayoutItem(item: BaseItemDto | null | undefined): boolean {
    return item?.Type === BaseItemKind.Movie;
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
 * The first entry is the default version, matching the classic version select.
 */
export function getSelectableVersions(item: BaseItemDto, canSelectMediaSource: boolean): MediaSourceInfo[] {
    if (!canSelectMediaSource) {
        return [];
    }

    const sources = (item.MediaSources ?? []).filter(source => source.Id);
    return sources.length > 1 ? sources : [];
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
