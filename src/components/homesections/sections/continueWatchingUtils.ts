import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import { getResumeInfo } from 'components/itemDetails/hero/detailHeroUtils';

/**
 * Builds the single Continue Watching row: everything in progress first (in the server's
 * most-recently-played order), then the next episode of each show being followed.
 * A show that already has an in-progress episode in the row does not get a second card.
 */
export function mergeContinueWatching(
    resumeItems: BaseItemDto[],
    nextUpItems: BaseItemDto[],
    limit: number
): BaseItemDto[] {
    const seenItemIds = new Set<string>();
    const seenSeriesIds = new Set<string>();
    const merged: BaseItemDto[] = [];

    for (const item of resumeItems) {
        if (!item.Id || seenItemIds.has(item.Id)) continue;
        merged.push(item);
        seenItemIds.add(item.Id);
        if (item.SeriesId) seenSeriesIds.add(item.SeriesId);
    }

    for (const item of nextUpItems) {
        if (!item.Id || seenItemIds.has(item.Id)) continue;
        if (item.SeriesId && seenSeriesIds.has(item.SeriesId)) continue;
        merged.push(item);
        seenItemIds.add(item.Id);
        if (item.SeriesId) seenSeriesIds.add(item.SeriesId);
    }

    return merged.slice(0, Math.max(0, limit));
}

export interface StatusFormatters {
    formatDuration: (ticks: number) => string
    translate: (key: string, ...args: string[]) => string
}

/** The card's last line: time left for something in progress, otherwise "Next Up". */
export function getContinueWatchingStatus(
    item: BaseItemDto,
    { formatDuration, translate }: StatusFormatters
): string {
    const resumeInfo = getResumeInfo(item.UserData?.PlaybackPositionTicks, item.RunTimeTicks);
    if (resumeInfo) {
        return translate('TimeRemainingValue', formatDuration(resumeInfo.remainingTicks));
    }

    return item.Type === 'Episode' ? translate('NextUp') : '';
}
