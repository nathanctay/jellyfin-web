import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import type { ApiClient } from 'jellyfin-apiclient';

import cardBuilder from 'components/cardbuilder/cardBuilder';
import { getBackdropShape } from 'components/cardbuilder/utils/shape';
import globalize from 'lib/globalize';
import datetime from 'scripts/datetime';
import type { UserSettings } from 'scripts/settings/userSettings';

import { getContinueWatchingStatus, mergeContinueWatching } from './continueWatchingUtils';
import { getNextUpFetchFn } from './nextUp';
import { getItemsToResumeFn } from './resume';
import type { SectionContainerElement, SectionOptions } from './section';

function getMaxItems({ enableOverflow }: SectionOptions) {
    return enableOverflow ? 24 : 15;
}

function getContinueWatchingFetchFn(
    apiClient: ApiClient,
    userSettings: UserSettings,
    options: SectionOptions
) {
    const fetchResume = getItemsToResumeFn(apiClient, 'Video', options);
    const fetchNextUp = getNextUpFetchFn(apiClient, userSettings, options);

    return function () {
        return Promise.all([ fetchResume(), fetchNextUp() ])
            .then(([ resume, nextUp ]) => mergeContinueWatching(
                resume.Items ?? [],
                nextUp.Items ?? [],
                getMaxItems(options)
            ));
    };
}

function getContinueWatchingTextLine(item: BaseItemDto) {
    return [ getContinueWatchingStatus(item, {
        formatDuration: (ticks) => datetime.getDisplayDuration(ticks),
        translate: (key, ...args) => globalize.translate(key, ...args)
    }) ];
}

function getContinueWatchingHtmlFn(
    useEpisodeImages: boolean,
    { enableOverflow }: SectionOptions
) {
    return function (items: BaseItemDto[]) {
        return cardBuilder.getCardsHtml({
            items: items,
            preferThumb: true,
            inheritThumb: !useEpisodeImages,
            shape: getBackdropShape(enableOverflow),
            overlayText: false,
            showTitle: true,
            showParentTitle: true,
            textLines: getContinueWatchingTextLine,
            lazy: true,
            showDetailsMenu: true,
            overlayPlayButton: true,
            // The text under each card already gives the time remaining.
            hidePlayCaption: true,
            context: 'home',
            centerText: true,
            allowBottomPadding: false,
            cardLayout: false,
            lines: 3
        });
    };
}

/**
 * One row for everything the user is partway through: in-progress videos plus the next
 * episode of each show they're following. Replaces the separate Continue Watching and
 * Next Up rows when both are enabled in the user's home screen settings.
 */
export function loadContinueWatching(
    elem: HTMLElement,
    apiClient: ApiClient,
    userSettings: UserSettings,
    options: SectionOptions
) {
    let html = '<h2 class="sectionTitle sectionTitle-cards padded-left">' + globalize.translate('HeaderContinueWatching') + '</h2>';
    const containerAttributes = 'is="emby-itemscontainer" data-monitor="videoplayback,markplayed"';

    if (options.enableOverflow) {
        html += '<div is="emby-scroller" class="padded-top-focusscale padded-bottom-focusscale" data-centerfocus="true">';
        html += `<div ${containerAttributes} class="itemsContainer scrollSlider focuscontainer-x"></div>`;
        html += '</div>';
    } else {
        html += `<div ${containerAttributes} class="itemsContainer padded-left padded-right vertical-wrap focuscontainer-x"></div>`;
    }

    elem.classList.add('hide');
    elem.innerHTML = html;

    const itemsContainer: SectionContainerElement | null = elem.querySelector('.itemsContainer');
    if (!itemsContainer) return;
    itemsContainer.fetchData = getContinueWatchingFetchFn(apiClient, userSettings, options);
    itemsContainer.getItemsHtml = getContinueWatchingHtmlFn(userSettings.useEpisodeImagesInNextUpAndResume(), options);
    itemsContainer.parentContainer = elem;
}
