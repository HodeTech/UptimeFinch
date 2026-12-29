import copy from './admin-guide-content.json' with { type: 'json' };
import { isRoute, type Route } from './navigation.ts';

export type GuideTopic = {
  path: Route;
  title: string;
  intro: string;
  steps: [string, string][];
};

// The signed-in guide and the offline manual use the same ordered translation pairs.
export function adminTopics(tr: (en: string, tr: string) => string): GuideTopic[] {
  function translate(pair: string[]) {
    if (pair.length !== 2 || !pair[0] || !pair[1]) throw new Error('Incomplete guide translation');
    return tr(pair[0], pair[1]);
  }
  return copy.map(({ path, title, intro, steps }) => {
    if (!isRoute(path)) throw new Error('Unknown guide destination');
    return {
      path, title: translate(title), intro: translate(intro),
      steps: steps.map(([label, text]) => [translate(label!), translate(text!)]),
    };
  });
}
