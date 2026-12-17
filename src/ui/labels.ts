/** A thin bar under the words of a tag, filled as far as some measure of what the tag names goes. */
export interface LabelBar {
  /** What it measures, which sets its colour: see `.label-bar.is-…` in the style sheet. */
  kind: 'morale' | 'food';
  /** How full it is, from 0 to 1. */
  share: number;
}

export interface LabelItem {
  text: string;
  /** Where the label points to on screen, in CSS pixels. */
  x: number;
  y: number;
  visible: boolean;
  /** The colour of the leader this belongs to, as a style sheet writes it; null for nobody's. */
  owner: string | null;
  /** Bars under the words, one under the other; none if left out. */
  bars?: readonly LabelBar[];
}

export interface Labels {
  update(items: readonly LabelItem[]): void;
}

/** One tag on screen: its words, and the bars under them. */
interface Tag {
  box: HTMLElement;
  words: HTMLElement;
  bars: HTMLElement;
  /** The coloured part of each bar, and how it was last drawn, so that nothing is touched that has not changed. */
  fills: { fill: HTMLElement; kind: string; width: string }[];
}

/** Small name tags that float over places in the world, such as settlements and armies. */
export function createLabels(container: HTMLElement): Labels {
  const tags: Tag[] = [];

  function newTag(): Tag {
    const box = document.createElement('div');
    box.className = 'label';
    const words = document.createElement('span');
    const bars = document.createElement('div');
    bars.className = 'label-bars';
    bars.hidden = true;
    box.append(words, bars);
    container.append(box);
    return { box, words, bars, fills: [] };
  }

  function showBars(tag: Tag, bars: readonly LabelBar[]): void {
    tag.bars.hidden = bars.length === 0;
    while (tag.fills.length < bars.length) {
      const bar = document.createElement('div');
      const fill = document.createElement('div');
      fill.className = 'label-fill';
      bar.append(fill);
      tag.bars.append(bar);
      tag.fills.push({ fill, kind: '', width: '' });
    }
    tag.fills.forEach((drawn, index) => {
      const bar = bars[index];
      const track = drawn.fill.parentElement!;
      track.hidden = !bar;
      if (!bar) return;
      if (drawn.kind !== bar.kind) {
        drawn.kind = bar.kind;
        track.className = `label-bar is-${bar.kind}`;
      }
      const width = `${Math.round(Math.max(0, Math.min(1, bar.share)) * 100)}%`;
      if (drawn.width !== width) {
        drawn.width = width;
        drawn.fill.style.width = width;
      }
    });
  }

  return {
    update(items) {
      while (tags.length < items.length) tags.push(newTag());
      tags.forEach((tag, index) => {
        const item = items[index];
        const { box } = tag;
        if (!item || !item.visible) {
          box.style.display = 'none';
          return;
        }
        box.style.display = '';
        if (tag.words.textContent !== item.text) tag.words.textContent = item.text;
        showBars(tag, item.bars ?? []);
        if (box.dataset.owner !== (item.owner ?? '')) {
          box.dataset.owner = item.owner ?? '';
          box.classList.toggle('is-owned', item.owner !== null);
          box.style.setProperty('--owner', item.owner ?? 'transparent');
        }
        // Tilted last, about its own middle: a tilt before the move would carry it off its spot.
        box.style.transform = `translate(${Math.round(item.x)}px, ${Math.round(item.y)}px) translate(-50%, -100%) rotate(var(--sign-tilt))`;
      });
    },
  };
}
