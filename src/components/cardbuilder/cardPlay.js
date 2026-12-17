import escapeHtml from 'escape-html';

import { getPlayLabel, getResumeInfo } from 'components/itemDetails/hero/detailHeroUtils';
import { getNextUpEpisode, playWithVersionChoice } from 'components/itemDetails/hero/heroPlayback';
import VersionMenu from 'components/itemDetails/hero/versionMenu';
import { playbackManager } from 'components/playback/playbackmanager';
import { ItemAction } from 'constants/itemAction';
import globalize from 'lib/globalize';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import datetime from 'scripts/datetime';
import Events from 'utils/events';

import './cardPlay.scss';

/**
 * The cards' hover Play, made to behave like the details page's: a show continues with its
 * next episode from where it was left, and an item with several versions asks which one.
 */

/** Item types whose Play goes through the details page's logic; everything else plays as before. */
const SMART_PLAY_TYPES = new Set([ 'Movie', 'Episode', 'Series' ]);

/** How long a show's next episode is reused for its label and Play, in milliseconds. */
export const NEXT_UP_CACHE_MS = 60 * 1000;

const nextUpCache = new Map();
let versionMenu = null;
let listening = false;

const translate = (key) => globalize.translate(key);

/**
 * The tooltip of a card's Play button: "Resume" or "Play". A show's is "Play" until hovering
 * the card looks up the episode it continues with.
 */
export function getCardPlayTitle(item) {
    listen();
    return getPlayLabel(item.Type === 'Series' ? null : item, false, translate).title;
}

/**
 * The caption under a card's Play button as first drawn. Something started says how much of it
 * is left ("1h 36m remaining"). A show's is empty until hovering the card fills it in.
 */
export function getCardPlayCaption(item) {
    return { label: '', detail: item.Type === 'Series' ? '' : getRemainingText(item) };
}

/**
 * The round Play button of a card's hover overlay (CardPlayButton.tsx is the React one),
 * with its caption unless `caption` is false; empty lines are hidden.
 */
export function getCardPlayButtonHtml(item, { caption = true } = {}) {
    let captionHtml = '';
    if (caption) {
        const { label, detail } = getCardPlayCaption(item);
        captionHtml = '<span class="cardPlayButtonCaption">'
            + `<span class="cardPlayButtonLabel">${escapeHtml(label)}</span>`
            + `<span class="cardPlayButtonDetail">${escapeHtml(detail)}</span>`
            + '</span>';
    }

    return `<button type="button" class="cardOverlayButton cardOverlayButton-hover itemAction cardPlayButton" data-action="${ItemAction.Resume}" title="${escapeHtml(getCardPlayTitle(item))}">`
        + '<span class="material-icons cardPlayButtonIcon play_arrow" aria-hidden="true"></span>'
        + captionHtml
        + '</button>';
}

/** A show's caption: which episode its Play continues with, and how much of it is left. */
export function getEpisodeCaption(episode) {
    const { title, label } = getPlayLabel(episode, true, translate);
    return { title, label, detail: getRemainingText(episode) };
}

/** "17m remaining" for something started; empty otherwise. */
function getRemainingText(item) {
    const resumeInfo = getResumeInfo(item.UserData?.PlaybackPositionTicks, item.RunTimeTicks);
    return resumeInfo ?
        globalize.translate('TimeRemainingValue', datetime.getDisplayDuration(resumeInfo.remainingTicks)) :
        '';
}

/**
 * Plays what a card stands for, the way the details page would.
 * @param {HTMLElement} card - The card (or list item) carrying data-id, data-type and data-serverid.
 * @param {HTMLElement} button - What was pressed; the version menu opens next to it.
 * @param {() => void} playAsBefore - The ordinary play, used for other types and when lookups fail.
 * @returns {boolean} Whether the card was handled here.
 */
export function playFromCard(card, button, playAsBefore) {
    const type = card.getAttribute('data-type');
    if (!SMART_PLAY_TYPES.has(type)) {
        return false;
    }

    const serverId = card.getAttribute('data-serverid');
    const id = card.getAttribute('data-id');

    getPlayTarget(serverId, id, type).then((target) => {
        if (!target) {
            // A show with no next episode: the ordinary play starts it from the top.
            playAsBefore();
            return;
        }

        playWithVersionChoice(target, button, getVersionMenu(), true, { floating: true });
    }).catch((err) => {
        console.error('[CardPlay] could not look up what to play, playing as before', err);
        playAsBefore();
    });

    return true;
}

/**
 * A show's next episode (null when there is none), otherwise the item itself, fetched fresh
 * for its versions and current resume point.
 */
function getPlayTarget(serverId, id, type) {
    if (type === 'Series') {
        return getCachedNextUp(serverId, id);
    }

    const apiClient = ServerConnections.getApiClient(serverId);
    return apiClient.getItem(apiClient.getCurrentUserId(), id);
}

function getCachedNextUp(serverId, seriesId) {
    const key = `${serverId}:${seriesId}`;
    const cached = nextUpCache.get(key);
    if (cached && Date.now() - cached.time < NEXT_UP_CACHE_MS) {
        return cached.promise;
    }

    const promise = getNextUpEpisode(ServerConnections.getApiClient(serverId), seriesId);
    nextUpCache.set(key, { time: Date.now(), promise });
    // A failed lookup must not be reused.
    promise.catch(() => nextUpCache.delete(key));
    return promise;
}

function getVersionMenu() {
    versionMenu ??= new VersionMenu();
    return versionMenu;
}

/** Hovering a show's card names the episode its Play continues with. */
function onPointerOver(e) {
    if (e.pointerType !== 'mouse') {
        return;
    }

    const card = e.target.closest?.('.card[data-type="Series"]');
    const button = card?.querySelector('.cardPlayButton:not([data-labelled])');
    // No caption (hidePlayCaption), nothing to fill in.
    if (!button?.querySelector('.cardPlayButtonCaption')) {
        return;
    }

    button.setAttribute('data-labelled', 'true');
    getCachedNextUp(card.getAttribute('data-serverid'), card.getAttribute('data-id')).then((episode) => {
        // No next episode: the show starts from the top, which the bare Play says well enough.
        const { title, label, detail } = episode ? getEpisodeCaption(episode) : { title: button.title, label: '', detail: '' };
        button.title = title;
        button.querySelector('.cardPlayButtonLabel').textContent = label;
        button.querySelector('.cardPlayButtonDetail').textContent = detail;
    }).catch((err) => {
        console.error('[CardPlay] could not look up the next episode', err);
        button.removeAttribute('data-labelled');
    });
}

/** The floating menu does not follow its card, so it closes once the page scrolls or changes. */
function closeVersionMenu() {
    versionMenu?.close();
}

/** Progress has changed: look shows' next episodes up again on the next hover. */
function onPlaybackStop() {
    nextUpCache.clear();
    for (const button of document.querySelectorAll('.cardPlayButton[data-labelled]')) {
        button.removeAttribute('data-labelled');
    }
}

function listen() {
    if (listening) {
        return;
    }

    listening = true;
    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('scroll', closeVersionMenu, { capture: true, passive: true });
    window.addEventListener('hashchange', closeVersionMenu);
    Events.on(playbackManager, 'playbackstop', onPlaybackStop);
}
