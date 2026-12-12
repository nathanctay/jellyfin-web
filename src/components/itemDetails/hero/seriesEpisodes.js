import escapeHtml from 'escape-html';

import imageLoader from 'components/images/imageLoader';
import listView from 'components/listview/listview';
import layoutManager from 'components/layoutManager';

const EPISODE_FIELDS = 'ItemCounts,PrimaryImageAspectRatio,CanDelete,MediaSourceCount,Overview';

/**
 * The show page's episode browser: a season picker (or a plain title for a single season)
 * with season-level actions, above that season's episodes as a vertical list.
 */
export default class SeriesEpisodes {
    /**
     * @param {HTMLElement} page
     * @param {{onSeasonMenu: (season: Object, button: HTMLElement) => void}} callbacks
     *   onSeasonMenu: open the context menu for a season (the page owns the user and reloads).
     */
    constructor(page, callbacks) {
        this.section = page.querySelector('.detailEpisodesSection');
        this.title = this.section.querySelector('.detailEpisodesTitle');
        this.selectContainer = this.section.querySelector('.detailSeasonSelectContainer');
        this.select = this.section.querySelector('.detailSeasonSelect');
        this.playstateButton = this.section.querySelector('.btnSeasonPlaystate');
        this.moreButton = this.section.querySelector('.btnSeasonMore');
        this.list = this.section.querySelector('.detailEpisodesList');
        this.callbacks = callbacks;

        this.apiClient = null;
        this.series = null;
        this.seasons = [];
        this.loadToken = 0;

        this.select.addEventListener('change', () => this.showSeason(this.select.value));
        this.moreButton.addEventListener('click', () => {
            const season = this.getSelectedSeason();
            if (season) {
                this.callbacks.onSeasonMenu(season, this.moreButton);
            }
        });
    }

    /**
     * @param {Object} apiClient
     * @param {Object} series
     * @param {Object[]} seasons - In display order.
     * @param {string|null} selectedSeasonId
     * @returns {Promise<void>} Resolves once the selected season's episodes are rendered.
     */
    render(apiClient, series, seasons, selectedSeasonId) {
        this.apiClient = apiClient;
        this.series = series;
        this.seasons = seasons;

        if (!seasons.length) {
            this.hide();
            return Promise.resolve();
        }

        const hasChoice = seasons.length > 1;
        this.select.innerHTML = seasons.map(season =>
            `<option value="${escapeHtml(season.Id)}">${escapeHtml(season.Name || '')}</option>`
        ).join('');
        this.selectContainer.classList.toggle('hide', !hasChoice);
        this.title.classList.toggle('hide', hasChoice);
        this.section.classList.remove('hide');

        return this.showSeason(selectedSeasonId || seasons[0].Id);
    }

    hide() {
        this.loadToken++;
        this.section.classList.add('hide');
        this.list.innerHTML = '';
        this.seasons = [];
    }

    getSelectedSeason() {
        return this.seasons.find(season => season.Id === this.select.value) ?? null;
    }

    /** Reloads the selected season, e.g. after its context menu changed something. */
    refresh() {
        return this.showSeason(this.select.value);
    }

    showSeason(seasonId) {
        const season = this.seasons.find(s => s.Id === seasonId) ?? this.seasons[0];
        const token = ++this.loadToken;

        this.select.value = season.Id;
        this.title.textContent = season.Name || '';
        this.renderSeasonButtons(season);

        return this.apiClient.getEpisodes(this.series.Id, {
            seasonId: season.Id,
            userId: this.apiClient.getCurrentUserId(),
            Fields: EPISODE_FIELDS
        }).then(result => {
            // A newer season choice superseded this request.
            if (token !== this.loadToken) {
                return;
            }

            this.list.innerHTML = listView.getListViewHtml({
                items: result.Items,
                showIndexNumber: false,
                enableOverview: true,
                enablePlayedButton: !layoutManager.mobile,
                infoButton: false,
                imageSize: 'large',
                enableSideMediaInfo: false,
                highlight: false,
                action: 'link',
                imagePlayButton: true,
                includeParentInfoInTitle: false
            });
            imageLoader.lazyChildren(this.list);
        }).catch(err => {
            console.error('[SeriesEpisodes] failed to load episodes for season', season.Id, err);
            if (token === this.loadToken) {
                this.list.innerHTML = '';
            }
        });
    }

    renderSeasonButtons(season) {
        this.playstateButton.classList.remove('hide');
        this.playstateButton.setItem(season);
        this.moreButton.classList.remove('hide');
    }
}
