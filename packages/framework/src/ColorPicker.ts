import van from "vanjs-core";
import "./ColorPicker.css";
const { div } = van.tags;

export function ColorPicker(resolution = 256, redInitial = 0, greenInitial = 0, blueInitial = 0) {
  const red = van.state(redInitial);
  const green = van.state(greenInitial);
  const blue = van.state(blueInitial);
  const rgbText = () => `rgb(${Math.round(red.val)}, ${Math.round(green.val)}, ${Math.round(blue.val)})`;
  const backgroundPreviewTextColor = () => {
    const luminance = 0.299 * red.val + 0.587 * green.val + 0.114 * blue.val;
    return luminance > 160 ? "#111111" : "#f8f8f8";
  };

  const slider = (getStyle: (value: number) => string, onSelect: (value: number) => void) =>
    div(
      { class: "colorslider" },
      Array.from({ length: resolution }, (_, i) =>
        div({
          class: "colorslider-step",
          style: () => getStyle((i / resolution) * 256),
          onclick: () => onSelect((i / resolution) * 256),
        }),
      ),
    );

  const channel = (
    name: string,
    state: ReturnType<typeof van.state<number>>,
    fixedColor: (value: number) => string,
  ) =>
    div(
      { class: `color-picker-channel color-picker-channel-${name}` },
      slider(fixedColor, value => (state.val = value)),
      slider(
        value =>
          name === "red"
            ? `background-color: rgb(${value}, ${green.val}, ${blue.val})`
            : name === "green"
              ? `background-color: rgb(${red.val}, ${value}, ${blue.val})`
              : `background-color: rgb(${red.val}, ${green.val}, ${value})`,
        value => (state.val = value),
      ),
    );

  return div(
    {
      class: "color-picker",
      style: () => `--resolution: ${resolution};`,
    },
    channel("red", red, value => `background-color: rgb(${value}, 0, 0)`),
    channel("green", green, value => `background-color: rgb(0, ${value}, 0)`),
    channel("blue", blue, value => `background-color: rgb(0, 0, ${value})`),
    div(
      { class: "color-picker-previews" },
      div(
        {
          class: "color-picker-preview color-picker-preview-text",
          style: () => `color: ${rgbText()};`,
        },
        () => rgbText(),
      ),
      div(
        {
          class: "color-picker-preview color-picker-preview-background",
          style: () => `background-color: ${rgbText()}; color: ${backgroundPreviewTextColor()};`,
        },
        () => rgbText(),
      ),
    ),
  );
}
