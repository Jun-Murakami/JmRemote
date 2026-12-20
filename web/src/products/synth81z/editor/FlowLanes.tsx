// The lanes beside the operator rows (the plugin's OperatorFlowLanes): on the left the algorithm's
// modulation paths in red with OP4's feedback loop (dashed, faint while FEEDBACK is 0), on the
// right each carrier's output in its operator's colour.
import { alpha } from '@mui/material/styles';
import { useId } from 'react';
import { type Algorithm, carrierPaths, feedbackPath, modulationPaths } from './algorithms';
import { LANE_MOD, OP_FRAME_ALPHA, OP_FRAME_COLORS } from './labels';

function Arrow({ id, color }: { id: string; color: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 6 6"
      refX={5.5}
      refY={3}
      markerWidth={5}
      markerHeight={5}
      orient="auto-start-reverse"
    >
      <path d="M 0 0 L 6 3 L 0 6 z" fill={color} />
    </marker>
  );
}

export function FlowLanes({
  algorithm,
  side,
  rowCenters,
  width,
  height,
  feedbackOn,
}: {
  algorithm: Algorithm;
  side: 'modulation' | 'carrier';
  /** OP1..OP4's row centres, from the lane's top. */
  rowCenters: number[];
  width: number;
  height: number;
  feedbackOn?: boolean;
}) {
  const arrow = useId();
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={side === 'modulation' ? 'Modulation routing' : 'Carrier output'}
      style={{ display: 'block', flexShrink: 0, overflow: 'visible' }}
    >
      {side === 'modulation' ? (
        <>
          <defs>
            <Arrow id={arrow} color={LANE_MOD} />
          </defs>
          {modulationPaths(algorithm, rowCenters, width).map((p) => (
            <path
              key={p.key}
              d={p.d}
              fill="none"
              stroke={LANE_MOD}
              strokeWidth={1.4}
              markerEnd={`url(#${arrow})`}
            />
          ))}
          <path
            d={feedbackPath(rowCenters, width)}
            fill="none"
            stroke={feedbackOn ? LANE_MOD : alpha(LANE_MOD, 0.25)}
            strokeWidth={1.2}
            strokeDasharray="3 2"
            markerEnd={feedbackOn ? `url(#${arrow})` : undefined}
          />
        </>
      ) : (
        carrierPaths(algorithm, rowCenters, width).map((p, i) => {
          const op = algorithm.carriers[i];
          const color = alpha(OP_FRAME_COLORS[op], OP_FRAME_ALPHA);
          return (
            <g key={p.key}>
              <defs>
                <Arrow id={`${arrow}-${op}`} color={color} />
              </defs>
              <path
                d={p.d}
                fill="none"
                stroke={color}
                strokeWidth={1.6}
                markerEnd={`url(#${arrow}-${op})`}
              />
            </g>
          );
        })
      )}
    </svg>
  );
}
