import itemHelper from 'components/itemHelper';
import mediaInfo from 'components/mediainfo/mediainfo';
import { playbackManager } from 'components/playback/playbackmanager';
import globalize from 'lib/globalize';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import datetime from 'scripts/datetime';

import { describeVersion, getSelectableVersions } from './detailHeroUtils';

/**
 * Play behaviour shared by the details-page hero and the home carousel: a show plays its
 * next episode, and an item with several versions asks which one to play.
 */

export function canSelectMediaSource(item) {
    return !!item.MediaSources
        && itemHelper.supportsMediaSourceSelection(item)
        && playbackManager.getSupportedCommands().indexOf('PlayMediaSource') !== -1
        && playbackManager.canPlay(item);
}

/** The episode a show's Play button continues with, or null when there is none. */
export function getNextUpEpisode(apiClient, seriesId) {
    return apiClient.getNextUpEpisodes({
        SeriesId: seriesId,
        UserId: apiClient.getCurrentUserId(),
        Limit: 1,
        Fields: 'MediaSources,MediaSourceCount',
        EnableTotalRecordCount: false
    }).then(result => result.Items?.[0] ?? null);
}

/**
 * The default version's own item, with its runtime and progress, when that is not the item
 * itself: Play picks the default version, so its button should describe that one. Resolves to
 * null when the item is its own default, or there is no choice of version.
 */
export function getDefaultVersionItem(item) {
    const defaultId = getSelectableVersions(item, canSelectMediaSource(item))[0]?.Id;
    if (!defaultId || defaultId === item.Id) {
        return Promise.resolve(null);
    }

    const apiClient = ServerConnections.getApiClient(item.ServerId);
    return apiClient.getItem(apiClient.getCurrentUserId(), defaultId);
}

function getStartPosition(item, resume) {
    return resume ? (item.UserData?.PlaybackPositionTicks || 0) : 0;
}

/**
 * Plays one version of an item without explicit track indexes, so the player applies
 * the user's audio and subtitle preferences to that version.
 * @param {Object} item
 * @param {string|undefined} mediaSourceId - Version to play; undefined for the item's own.
 * @param {boolean} resume - Continue from the saved position instead of the start.
 */
export function playVersion(item, mediaSourceId, resume) {
    const play = (startPositionTicks) => playbackManager.play({
        items: [item],
        mediaSourceId,
        startPositionTicks
    });

    // Alternate versions are items of their own; resume from that version's progress.
    if (!resume || !mediaSourceId || mediaSourceId === item.Id) {
        return play(getStartPosition(item, resume));
    }

    const apiClient = ServerConnections.getApiClient(item.ServerId);
    return apiClient.getItem(apiClient.getCurrentUserId(), mediaSourceId).then(function (versionItem) {
        return play(getStartPosition(versionItem, resume));
    }).catch(function (err) {
        console.error('[HeroPlayback] failed to load version progress, playing from the start', err);
        return play(0);
    });
}

/**
 * Opens the version menu under the button when the item has several versions.
 * @param {Object} item - Needs MediaSources for the version choice.
 * @param {HTMLElement} button
 * @param {import('./versionMenu').default} versionMenu
 * @param {boolean} resume
 * @param {Object} [menuOptions] - Passed on to the menu's open().
 * @returns {boolean} Whether there was a choice to offer.
 */
export function openVersionChoice(item, button, versionMenu, resume, menuOptions = {}) {
    const versions = getSelectableVersions(item, canSelectMediaSource(item));
    if (versions.length < 2) {
        return false;
    }

    const options = versions.map(source => describeVersion(source, {
        getResolutionText: mediaInfo.getResolutionText,
        formatDuration: datetime.getDisplayDuration
    }));

    versionMenu.open(button, options, versionId => playVersion(item, versionId, resume), {
        title: globalize.translate('HeaderSelectVersion'),
        defaultLabel: globalize.translate('Default'),
        ...menuOptions
    });
    return true;
}

/**
 * Plays the item, or, when it has several versions, opens the version menu under the
 * button. Pressing the same button again while the menu is open plays the default version.
 * @param {Object} item - Needs MediaSources for the version choice.
 * @param {HTMLElement} button
 * @param {import('./versionMenu').default} versionMenu
 * @param {boolean} resume
 * @param {Object} [menuOptions] - Passed on to the menu's open().
 */
export function playWithVersionChoice(item, button, versionMenu, resume, menuOptions = {}) {
    const versions = getSelectableVersions(item, canSelectMediaSource(item));

    if (versions.length >= 2 && versionMenu.isOpenFor(button)) {
        versionMenu.close();
        playVersion(item, versions[0].Id, resume);
        return;
    }

    if (!openVersionChoice(item, button, versionMenu, resume, menuOptions)) {
        versionMenu.close();
        playVersion(item, versions[0]?.Id, resume);
    }
}
