import './torn-edge.css';
import './torn-paper.css';

/**
 * The paper of an open sheet: torn edges at any size, for the price of three flat fills. Put it first inside the sheet,
 * give the sheet `isolate`, no background and no outline of its own, and set `--torn-tint` when the sheet has no
 * `--material-tint`.
 */
export function TornPaper() {
  return <span aria-hidden="true" className="torn-paper" />;
}
