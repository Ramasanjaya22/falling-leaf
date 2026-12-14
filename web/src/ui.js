// Port of ui.gd as HTML over the canvas, laid out on the same 1600x960 sheet.
// `text` holds the words, `ring` the pointer ring; main.js scales both.
export const RADIUS = 60; // catching radius in pixels of the 1600x960 canvas

export class Ui {
	constructor(press) {
		this.press = press;
		this.text = document.getElementById('ui');
		this.ring = document.getElementById('ring');
		this.cursor = document.getElementById('cursor');
		this.percent = this.label(this.text, '', 26, 48, 36);
		this.percent.classList.add('percent');
		this.screens = [];
		this.current = null;

		this.menu = this.screen();
		this.label(this.menu, 'Falling Leaf', 96, 110, 110);
		this.subtitle = this.label(this.menu, 'Sweep the cursor to bring the little cubes back to their leaf.', 24, 116, 240);
		this.button(this.menu, 'Begin', 'play', 104, 310, 44);
		this.turn = this.label(this.menu, 'Turn your phone sideways for a larger view.', 22, 116, 392);
		this.turn.classList.add('turn');

		this.pause = this.screen();
		this.label(this.pause, 'Paused', 64, 110, 110);
		this.button(this.pause, 'Resume', 'resume', 104, 230, 36);
		this.button(this.pause, 'Menu', 'menu', 106, 300, 30);
		// keys M and C, for those without a keyboard
		this.sound = this.button(this.pause, 'Sound: on', 'mute', 106, 360, 30);
		this.calm = this.button(this.pause, 'Calm motion: off', 'calm', 106, 420, 30);
		this.sound.classList.add('touch-only');
		this.calm.classList.add('touch-only');

		this.end = this.screen();
		this.endTitle = this.label(this.end, '', 64, 110, 90);
		this.endText = this.label(this.end, '', 28, 114, 180);
		this.again = this.button(this.end, 'Play again (R)', 'restart', 104, 250, 32);
		this.button(this.end, 'Menu', 'menu', 106, 310, 28);

		// outside the scaled sheets: a finger needs it the same size on every screen
		this.pauseButton = this.button(document.body, 'Pause', 'pause', 0, 0, 18);
		this.pauseButton.id = 'pause';
		this.pauseButton.hidden = true;
		this.show(this.menu);
	}

	screen() {
		const screen = document.createElement('div');
		screen.className = 'screen';
		this.text.append(screen);
		this.screens.push(screen);
		return screen;
	}

	place(element, parent, text, size, x, y) {
		element.textContent = text;
		if (parent !== document.body) {
			element.style.left = `${x}px`;
			element.style.top = `${y}px`;
		}
		element.style.fontSize = `${size}px`;
		parent.append(element);
		return element;
	}

	label(parent, text, size, x, y) {
		return this.place(document.createElement('div'), parent, text, size, x, y);
	}

	button(parent, text, action, x, y, size) {
		const button = this.place(document.createElement('button'), parent, text, size, x, y);
		button.type = 'button';
		button.tabIndex = -1;
		button.addEventListener('click', () => this.press(action));
		return button;
	}

	// for phones, from the first touch on
	useTouch() {
		document.body.classList.add('touch');
		this.subtitle.textContent = 'Drag your finger to bring the little cubes back to their leaf.';
		this.again.textContent = 'Play again';
	}

	show(which) {
		for (const screen of this.screens) screen.style.display = screen === which ? 'block' : 'none';
		this.current = which;
		this.alpha = 0;
		if (which) which.style.opacity = 0;
	}

	// screens fade in over 0.8 s of game frames
	process(delta) {
		if (!this.current || this.alpha >= 1) return;
		this.alpha = Math.min(1, this.alpha + delta / 0.8);
		this.current.style.opacity = this.alpha;
	}

	showEnd(saved) {
		this.endTitle.textContent = `${Math.round(saved)}% of the leaf saved`;
		if (saved >= 85) this.endText.textContent = 'The leaf is almost whole. Thank you for looking after it.';
		else if (saved >= 55) this.endText.textContent = 'So much has come home. Take a slow breath.';
		else this.endText.textContent = 'Some of it drifted away, and that is all right.';
		this.show(this.end);
	}
}
