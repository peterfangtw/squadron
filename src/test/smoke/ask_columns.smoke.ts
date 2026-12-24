/**
 * How the ask layer splits its width between the options and the preview.
 *
 * `question.test.ts` holds what the sizing node contains; every claim here is a
 * box, and jsdom has none. The fake CLI's `ask previews` puts the question on a
 * real pipe: a wide, tall sample first, then a pair of short ones, one of them
 * under a name longer than the column. Where scrollbars overlay, as on a default
 * macOS, nothing here sees the room `.qprev-size` reserves for one.
 */
import * as assert from 'node:assert/strict';
import * as boot from './boot';
import { pids, startFromDraft, waitForNewPid } from './kit';

type Boxes = {
  options: number;
  preview: number;
  /** Pixels of the shown sample past the preview's right edge. */
  hidden: number;
  stacked: boolean;
};

const question = () => boot.panel().locator('#question');

/** The board at `width`, whatever the window is: the layer is its container's. */
async function boardWidth(width: number | undefined): Promise<void> {
  await boot
    .panel()
    .locator('#board')
    .evaluate((node, px) => {
      node.style.flex = px === undefined ? '' : 'none';
      node.style.width = px === undefined ? '' : px + 'px';
    }, width);
}

const boxes = (): Promise<Boxes> =>
  question()
    .locator('.qblock')
    .evaluate((block) => {
      const options = block.querySelector('.qcol')!.getBoundingClientRect();
      const pre = block.querySelector('.qprev')!;
      const preview = pre.getBoundingClientRect();
      return {
        options: options.width,
        preview: preview.width,
        hidden: pre.scrollWidth - pre.clientWidth,
        stacked: preview.top >= options.bottom
      };
    });

boot.section('the ask’s two columns, in the real IDE', () => {
  boot.step('fits the preview first, and holds the divide still', async () => {
    await boot.openPanel();
    const before = await pids();
    await startFromDraft('ask previews');
    const pid = await waitForNewPid(before);
    // The launcher first, so the ask has landed: a press on a waiting card opens
    // the layer itself, and a launcher press after that would shut it again.
    await boot.panel().locator('#qlaunch').waitFor({ timeout: 30_000 });
    await boot.panel().locator(`.card[data-pid="${pid}"]`).click();
    await question().locator('.qprev').waitFor({ timeout: 30_000 });
    try {
      await boardWidth(1290);
      const wide = await boxes();
      assert.equal(wide.hidden, 0, `the preview is cut off by ${wide.hidden}px`);
      assert.ok(wide.options >= 420, `the options fell to ${wide.options}px`);

      await question().locator('.qopt').nth(1).hover();
      await question().locator('.qprev-cap .of', { hasText: 'Edit first' }).waitFor();
      assert.equal((await boxes()).options, wide.options, 'a peek moved the divide');

      await question().locator('.qother-pick').click();
      const box = question().locator('.qother-in .ProseMirror');
      const words = 'a long answer '.repeat(12).trim();
      await box.pressSequentially(words);
      assert.equal(await box.textContent(), words, 'the words never reached the box');
      assert.equal((await boxes()).options, wide.options, 'typing moved the divide');

      await boardWidth(640);
      const tight = await boxes();
      assert.ok(tight.options >= 280, `the options fell to ${tight.options}px`);
      assert.ok(tight.preview >= 240, `the preview fell to ${tight.preview}px`);
      assert.equal(tight.stacked, false);

      await boardWidth(590);
      assert.equal((await boxes()).stacked, true, 'a narrow board no longer stacks them');

      await boardWidth(1290);
      await question().locator('.step', { hasText: 'Layout' }).click();
      await question().locator('.qtext', { hasText: 'Which layout?' }).waitFor();
      const short = await boxes();
      assert.ok(short.options > wide.options, 'a short preview kept the options’ room');
      assert.equal(short.hidden, 0);
      assert.ok(short.preview >= 390, `a short preview fell to ${short.preview}px`);
      await question().locator('.qopt').nth(1).hover();
      await question().locator('.qprev-cap .of', { hasText: 'Stack them' }).waitFor();
      assert.equal((await boxes()).options, short.options, 'a long name moved the divide');
      await question().locator('.qother-pick').hover();
      await question().locator('.qprev.words').waitFor();
      const notice = await boxes();
      assert.equal(notice.options, short.options, 'the own-words notice moved the divide');
      assert.equal(notice.hidden, 0, 'the own-words notice is cut off');
    } finally {
      await boardWidth(undefined);
    }
  });
});
