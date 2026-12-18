// About / licence dialog of the hub window, opened from the credit (as in the Zero series and
// Synth-80): the hub itself (AGPL-3.0-or-later), then the Rust crates linked into the app and the
// npm packages of the two web bundles it carries. Clicking a licence name shows its text (one at
// a time); the texts come from third-party-licenses.json (scripts/generate-licenses.ts), loaded
// only when the dialog first opens.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import Divider from '@mui/material/Divider';
import MuiLink from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { Fragment, Suspense, use, useState } from 'react';
import { monoFontFamily } from '../design';
import { hubApi } from './hubApi';
import type { PackageNotice, Platform, ThirdPartyLicenses } from './licenseTypes';

const HUB_VERSION = typeof __HUB_VERSION__ === 'string' ? __HUB_VERSION__ : '0.0.0';
const AUTHOR_URL = 'https://jun-murakami.web.app/';
const SOURCE_URL = 'https://github.com/Jun-Murakami/JmRemote';
const AGPL_URL = 'https://www.gnu.org/licenses/agpl-3.0.html';

let licensesPromise: Promise<ThirdPartyLicenses> | null = null;
/** The notices, loaded once (a separate chunk, so the window starts without them). */
function loadLicenses(): Promise<ThirdPartyLicenses> {
  if (!licensesPromise) {
    licensesPromise = import('./third-party-licenses.json').then(
      (m) => m.default as unknown as ThirdPartyLicenses,
    );
  }
  return licensesPromise;
}

const PLATFORM_LABELS: Record<Platform, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
};

/** Opens a web page in the system browser (the window itself never navigates). */
function openExternal(event: React.MouseEvent, url: string) {
  event.preventDefault();
  void hubApi.openExternal(url);
}

function ExternalLink({ href, children, sx }: { href: string; children: React.ReactNode; sx?: object }) {
  return (
    <MuiLink href={href} onClick={(e) => openExternal(e, href)} sx={{ cursor: 'pointer', ...sx }}>
      {children}
    </MuiLink>
  );
}

function ExpandIcon({ expanded }: { expanded: boolean }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 24 24"
      aria-hidden="true"
      sx={{
        width: '0.95rem',
        height: '0.95rem',
        fill: 'currentColor',
        transform: expanded ? 'rotate(180deg)' : 'none',
        transition: 'transform 150ms',
      }}
    >
      <path d="M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z" />
    </Box>
  );
}

/** The licence name, as the button that shows or hides its text. */
function LicenseToggle({
  license,
  expanded,
  onToggle,
}: {
  license: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <MuiLink
      component="button"
      type="button"
      underline="hover"
      aria-expanded={expanded}
      title={expanded ? 'Hide license text' : 'Show license text'}
      onClick={onToggle}
      sx={{
        cursor: 'pointer',
        fontSize: 'inherit',
        color: 'inherit',
        display: 'inline-flex',
        alignItems: 'center',
        textAlign: 'left',
      }}
    >
      {license}
      <ExpandIcon expanded={expanded} />
    </MuiLink>
  );
}

function LicenseText({ notice, texts }: { notice: PackageNotice; texts: Record<string, string> }) {
  const body = notice.texts.map((key) => texts[key] ?? '').join(`\n\n${'-'.repeat(40)}\n\n`);
  return (
    <Collapse in unmountOnExit>
      {notice.standardText && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          The published package has no licence file; this is the standard text of the licence it
          declares.
        </Typography>
      )}
      <Box
        component="pre"
        sx={{
          m: 0,
          my: 0.5,
          p: 1,
          maxHeight: 180,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          fontFamily: monoFontFamily,
          fontSize: '0.65rem',
          lineHeight: 1.4,
          color: 'text.secondary',
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
          userSelect: 'text',
        }}
      >
        {body}
      </Box>
    </Collapse>
  );
}

const tableSx = {
  '& th, & td': { fontSize: '0.72rem', lineHeight: 1.2, py: 0.5, px: 1 },
  '& thead th': { fontWeight: 700 },
} as const;

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: '0.80rem' }}>
      {children}
    </Typography>
  );
}

/** One dependency table: name (and version), licence, then `columns`. */
function NoticeTable({
  label,
  nameHeader,
  notices,
  texts,
  columns,
  cells,
  expanded,
  onToggle,
}: {
  label: string;
  nameHeader: string;
  notices: PackageNotice[];
  texts: Record<string, string>;
  columns: string[];
  cells: (n: PackageNotice) => React.ReactNode[];
  expanded: string | null;
  onToggle: (key: string) => void;
}) {
  const span = 2 + columns.length;
  return (
    <TableContainer
      component={Paper}
      variant="outlined"
      sx={{ flexShrink: 0, maxHeight: 260, overflow: 'auto' }}
    >
      <Table size="small" stickyHeader aria-label={label} sx={tableSx}>
        <TableHead>
          <TableRow>
            <TableCell>{nameHeader}</TableCell>
            <TableCell>License</TableCell>
            {columns.map((c) => (
              <TableCell key={c}>{c}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {notices.map((n) => {
            const key = `${label}:${n.name}@${n.version}`;
            const open = expanded === key;
            return (
              <Fragment key={key}>
                <TableRow hover>
                  <TableCell>
                    {n.repository ? (
                      <ExternalLink href={n.repository} sx={{ fontWeight: 600, fontSize: '0.78rem' }}>
                        {n.name}
                      </ExternalLink>
                    ) : (
                      <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.78rem' }}>
                        {n.name}
                      </Typography>
                    )}
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', fontSize: '0.68rem' }}
                    >
                      {n.version}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <LicenseToggle license={n.license} expanded={open} onToggle={() => onToggle(key)} />
                  </TableCell>
                  {cells(n).map((cell, i) => (
                    <TableCell key={columns[i]} sx={{ color: 'text.secondary' }}>
                      {cell}
                    </TableCell>
                  ))}
                </TableRow>
                {open && (
                  <TableRow>
                    <TableCell colSpan={span}>
                      <LicenseText notice={n} texts={texts} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function DependencyLists() {
  const data = use(loadLicenses());
  const [expanded, setExpanded] = useState<string | null>(null);
  const toggle = (key: string) => setExpanded((cur) => (cur === key ? null : key));
  return (
    <>
      <SectionTitle>Backend Dependencies ({data.backend.length})</SectionTitle>
      <NoticeTable
        label="Backend dependencies"
        nameHeader="Crate"
        notices={data.backend}
        texts={data.texts}
        columns={['Used in']}
        cells={(n) => [(n.platforms ?? []).map((p) => PLATFORM_LABELS[p]).join(', ')]}
        expanded={expanded}
        onToggle={toggle}
      />
      <Divider sx={{ my: 0.5 }} />
      <SectionTitle>Frontend Dependencies ({data.frontend.length})</SectionTitle>
      <NoticeTable
        label="Frontend dependencies"
        nameHeader="Package"
        notices={data.frontend}
        texts={data.texts}
        columns={['Publisher']}
        cells={(n) => [n.publisher ?? '']}
        expanded={expanded}
        onToggle={toggle}
      />
    </>
  );
}

export function LicenseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      slotProps={{ paper: { sx: { maxHeight: '85vh', display: 'flex', flexDirection: 'column' } } }}
    >
      {/* Two tables, so the whole body scrolls (each table also keeps its own height). */}
      <DialogContent
        sx={{
          fontSize: '0.80rem',
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          p: 2,
        }}
      >
        <Box sx={{ textAlign: 'center', py: 0.5 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, letterSpacing: 0.3, fontSize: '1.25rem' }}>
            JmRemote Hub
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.72rem' }}>
            v{HUB_VERSION}
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.5, fontSize: '0.80rem' }}>
            Developed by <ExternalLink href={AUTHOR_URL}>Jun Murakami</ExternalLink>
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.78rem' }}>
            Made with Tauri
          </Typography>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', mt: 0.75, fontSize: '0.70rem' }}
          >
            Licensed under <ExternalLink href={AGPL_URL}>GNU AGPLv3 or later</ExternalLink>
            {' — '}
            <ExternalLink href={SOURCE_URL}>Source on GitHub</ExternalLink>
          </Typography>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{
              display: 'block',
              mt: 0.5,
              fontSize: '0.66rem',
              lineHeight: 1.35,
              fontStyle: 'italic',
              maxWidth: 480,
              mx: 'auto',
            }}
          >
            This program is distributed WITHOUT ANY WARRANTY; without even the implied warranty of
            MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
          </Typography>
        </Box>
        <Divider sx={{ my: 0.5 }} />
        <Suspense
          fallback={
            <Typography variant="body2" color="text.secondary">
              Loading…
            </Typography>
          }
        >
          <DependencyLists />
        </Suspense>
      </DialogContent>
      <DialogActions sx={{ px: 1, py: 0.5 }}>
        <Button
          onClick={onClose}
          variant="contained"
          size="small"
          sx={{ py: 0.25, px: 1.25, fontSize: '0.80rem' }}
        >
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
