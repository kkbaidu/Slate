'use client';

import type { ApexOptions } from 'apexcharts';
import { useEffect, useRef } from 'react';

/** One predefined chart. Users cannot configure it, which is what ApexCharts' free licence allows. */
export function Chart({ options, label }: { options: ApexOptions; label: string }) {
  const element = useRef<HTMLDivElement>(null);
  const shape = JSON.stringify(options);
  useEffect(() => {
    let chart: { destroy(): void } | undefined;
    let gone = false;
    const style = getComputedStyle(element.current!);
    const colour = (name: string) => style.getPropertyValue(name).trim();
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The library touches the window as soon as it loads.
    void import('apexcharts').then(({ default: ApexCharts }) => {
      if (gone) return;
      const made = new ApexCharts(element.current!, {
        colors: [colour('--accent')],
        dataLabels: { enabled: false },
        grid: { borderColor: colour('--line'), strokeDashArray: 4 },
        ...options,
        chart: {
          fontFamily: colour('--text'), foreColor: colour('--soft'), toolbar: { show: false }, zoom: { enabled: false },
          animations: { enabled: !calm }, ...options.chart,
        },
      } as ApexOptions);
      void made.render();
      chart = made;
    });
    return () => { gone = true; chart?.destroy(); };
    // Formatters are lost in the string, but they never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);
  return <div ref={element} role="img" aria-label={label} />;
}
