// Settings window. Every input carries data-path="group.key"; a change is sent to the main
// process, which validates it and returns the stored settings, which are shown again.

type SettingsObject = Record<string, Record<string, unknown> | unknown>;

const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-path]'));

function read(settings: SettingsObject, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((obj, key) => (obj as Record<string, unknown>)?.[key], settings);
}

function render(settings: SettingsObject): void {
  for (const input of inputs) {
    const value = read(settings, input.dataset.path!);
    if (input.type === 'checkbox') input.checked = Boolean(value);
    else if (document.activeElement !== input) input.value = String(value ?? '');
    const output = document.querySelector<HTMLOutputElement>(
      `output[data-for="${input.dataset.path}"]`,
    );
    if (output) output.textContent = `${Math.round(Number(value) * 100)}%`;
  }
}

async function save(input: HTMLInputElement): Promise<void> {
  let value: unknown;
  if (input.type === 'checkbox') value = input.checked;
  else if (input.type === 'number' || input.type === 'range') value = Number(input.value);
  else value = input.value;
  const stored = await window.lookfar.invoke<SettingsObject>(
    'settings:set',
    input.dataset.path,
    value,
  );
  render(stored);
}

for (const input of inputs) {
  // Sliders apply live while dragging; other inputs on commit.
  input.addEventListener(input.type === 'range' ? 'input' : 'change', () => void save(input));
}

window.lookfar.on('settings:changed', (settings) => render(settings as SettingsObject));
void window.lookfar.invoke<SettingsObject>('settings:get').then(render);
