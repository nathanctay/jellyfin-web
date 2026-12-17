import React, { useCallback } from 'react';

type ProgressDotProps = {
    index: number
    isActive: boolean
    durationMs: number
    paused: boolean
    cycle: number
    onSelect: (index: number) => void
};

function ProgressDot({ index, isActive, durationMs, paused, cycle, onSelect }: Readonly<ProgressDotProps>) {
    const handleClick = useCallback(() => onSelect(index), [onSelect, index]);

    return (
        <button
            type='button'
            className='homeCarouselProgressBarItem'
            aria-label={`Slide ${index + 1}`}
            aria-current={isActive}
            onClick={handleClick}
        >
            <span
                // A new cycle remounts the fill so it restarts with the autoplay timer.
                key={cycle}
                className={isActive ? 'homeCarouselProgressBarFill homeCarouselProgressBarFill--active' : 'homeCarouselProgressBarFill'}
                style={isActive ? { animationDuration: `${durationMs}ms`, animationPlayState: paused ? 'paused' : 'running' } : undefined}
            />
        </button>
    );
}

type CarouselProgressBarProps = {
    count: number
    activeIndex: number
    durationMs: number
    /** Autoplay is stopped: freeze the active fill. */
    paused?: boolean
    /** Changes whenever autoplay restarts its timer for the current slide. */
    cycle?: number
    onSelect: (index: number) => void
};

export default function CarouselProgressBar({
    count,
    activeIndex,
    durationMs,
    paused = false,
    cycle = 0,
    onSelect
}: Readonly<CarouselProgressBarProps>) {
    if (count <= 0) return null;

    return (
        <div className='homeCarouselProgressBar'>
            {Array.from({ length: count }, (_, i) => (
                <ProgressDot
                    key={i}
                    index={i}
                    isActive={i === activeIndex}
                    durationMs={durationMs}
                    paused={paused}
                    cycle={cycle}
                    onSelect={onSelect}
                />
            ))}
        </div>
    );
}
