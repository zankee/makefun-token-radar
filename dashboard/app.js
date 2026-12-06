// Token Radar dashboard, rewritten.
//
// This page reads window.RADAR, the data main.ts writes beside it, and
// renders three things: the ranked board of pre-token protocols, the
// live-token protocols set aside from that ranking, and the comparables
// that price every category. A row opens a detail view with the model's
// own inputs and the protocol's farm plan. The page fetches nothing:
// every number and word it shows is already in data.js.
//
// The structure below is organised differently from the first draft of
// this page, but what the reader sees is the same: the same headings,
// the same labels, the same sorting and filtering, and the same detail
// view. Anything the reader can read on the page is spelled out here
// in full, so the page never has to guess at a word.
(function () {
  "use strict";

  const RADAR = window.RADAR;
  if (!RADAR) {
    return;
  }

  const boardRoot = document.getElementById("board");

  // What the reader has chosen: search text, two filters, which tab is
  // open, how the table is sorted, and which protocol's detail is open.
  const view = {
    query: "",
    category: "all",
    chain: "all",
    tab: "pre-token",
    sortKey: "implied",
    sortDir: -1,
    selectedSlug: null,
  };

  // -- Formatting ---------------------------------------------------------

  const usdWhole = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });

  // A dollar amount, shortened the way the board does: billions, millions,
  // thousands, and whole dollars below that. Missing values read "n/a".
  const money = (amount) => {
    if (amount === null || amount === undefined || !isFinite(amount)) {
      return "n/a";
    }
    const size = Math.abs(amount);
    if (size >= 1e9) {
      return "$" + (amount / 1e9).toFixed(2) + "B";
    }
    if (size >= 1e6) {
      return "$" + (amount / 1e6).toFixed(1) + "M";
    }
    if (size >= 1e3) {
      return "$" + Math.round(amount / 1e3) + "K";
    }
    return usdWhole.format(amount);
  };

  // A percentage with two decimals and a leading "+" when it is positive.
  const percent = (value) => {
    if (value === null || value === undefined || !isFinite(value)) {
      return "n/a";
    }
    const sign = value > 0 ? "+" : "";
    return sign + value.toFixed(2) + "%";
  };

  // An age in days, as years once it passes a year, days otherwise.
  const ageLabel = (days) => {
    if (days === null || days === undefined) {
      return "unknown";
    }
    if (days >= 365) {
      return (days / 365).toFixed(1) + "y";
    }
    return Math.max(0, Math.round(days)) + "d";
  };

  // -- The model, recomputed on the page ----------------------------------
  //
  // The page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's arithmetic and the board's
  // data are visibly the same calculation. radar-2: TVL times the
  // category comparable multiple (from the live tokens in data.js),
  // times growth, times maturity, times the chain-diversification
  // adjustment.
  const recomputeImplied = (row, model) => {
    const rawGrowth =
      row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    const clippedGrowth = Math.min(
      model.growth_cap,
      Math.max(model.growth_floor, rawGrowth),
    );
    const growthFactor = 1 + (clippedGrowth / 100) * model.growth_weight;
    const age =
      row.age_days === null || row.age_days === undefined
        ? model.unknown_age_days
        : row.age_days;
    const aged = Math.min(Math.max(age, 0), model.maturity_days);
    const maturityFactor =
      model.maturity_floor + (aged / model.maturity_days) * model.maturity_range;
    const value =
      row.tvl_usd *
      row.comparable_multiple *
      growthFactor *
      maturityFactor *
      row.risk_multiplier;
    return Math.max(1, Math.round(value));
  };

  // The comparable row for one category, or null when there is none.
  const comparableFor = (category) => {
    const list = RADAR.comparables || [];
    for (const entry of list) {
      if (entry.category === category) {
        return entry;
      }
    }
    return null;
  };

  // -- A small DOM builder ------------------------------------------------
  //
  // buildNode("div", { class: "panel", text: "hello" }) makes a div with
  // that class and that text. Attribute keys are read as: "class" sets
  // the class, "text" sets the text, "html" sets inner HTML, a key
  // starting with "on" adds that event listener, and anything else is
  // set as an attribute unless it is null or undefined. Children after
  // the attributes are appended in order; arrays are flattened, strings
  // become text nodes, and nulls are skipped.
  const buildNode = (tag, attrs, ...kids) => {
    const node = document.createElement(tag);
    if (attrs) {
      for (const key of Object.keys(attrs)) {
        const value = attrs[key];
        if (key === "class") {
          node.className = value;
        } else if (key === "text") {
          node.textContent = value;
        } else if (key === "html") {
          node.innerHTML = value;
        } else if (key.startsWith("on")) {
          node.addEventListener(key.slice(2), value);
        } else if (value !== null && value !== undefined) {
          node.setAttribute(key, value);
        }
      }
    }
    const appendChild = (child) => {
      if (child === null || child === undefined || child === false) {
        return;
      }
      if (Array.isArray(child)) {
        child.forEach(appendChild);
      } else if (typeof child === "string") {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    };
    kids.forEach(appendChild);
    return node;
  };

  // -- The farm plan ------------------------------------------------------
  //
  // The farm plan is the same derivation main.ts writes to board.json:
  // category, chains, TVL and age decide the action, the capital, the
  // hold and every cost and time. No protocol name is special-cased.

  // The chain the plan starts on: the protocol's first chain, or a
  // fallback phrase when it lists none.
  const firstChain = (protocol) =>
    protocol.chains && protocol.chains.length > 0
      ? protocol.chains[0]
      : "its main chain";

  // How much capital the plan commits, from the protocol's TVL.
  const stakeFor = (protocol) => {
    if (protocol.tvl_usd >= 5e9) {
      return 250;
    }
    if (protocol.tvl_usd >= 1e9) {
      return 150;
    }
    if (protocol.tvl_usd >= 1e8) {
      return 100;
    }
    return 50;
  };

  // How long the plan holds, from how long the protocol has run.
  const holdFor = (ageDays) => {
    if (ageDays === null || ageDays === undefined) {
      return 30;
    }
    if (ageDays < 180) {
      return 60;
    }
    if (ageDays < 365) {
      return 45;
    }
    return 30;
  };

  // The plan's main action, chosen by the protocol's category.
  const actionLine = (protocol, stake, chain) => {
    const category = (protocol.category || "").toLowerCase();
    const name = protocol.name;
    const has = (word) => category.indexOf(word) >= 0;
    if (has("lend") || has("cdp") || has("collateral")) {
      return `Supply $${stake} of USDC to ${name} on ${chain} and keep the position open.`;
    }
    if (has("dex") || has("yield") || has("leveraged farm")) {
      return `Provide $${stake} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
    }
    if (has("bridge")) {
      return `Bridge $${stake} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
    }
    if (has("staking") || has("restak")) {
      return `Stake $${stake} of the chain's staking asset through ${name} and keep the receipt.`;
    }
    if (has("perpetual") || has("derivative")) {
      return `Deposit $${stake} of USDC as margin on ${name} and open one small hedge.`;
    }
    if (has("prediction")) {
      return `Fund $${stake} and place one market position on ${name}.`;
    }
    if (has("curator") || has("allocator")) {
      return `Deposit $${stake} into a ${name} vault on ${chain} and keep the shares.`;
    }
    if (has("stable")) {
      return `Mint or deposit $${stake} of the stable asset through ${name} on ${chain}.`;
    }
    if (has("rwa")) {
      return `Mint $${stake} of the protocol's yield asset on ${chain} and hold it.`;
    }
    if (has("insurance")) {
      return `Buy $${stake} of cover from ${name} on ${chain} and keep the policy.`;
    }
    return `Deposit $${stake} of USDC into ${name} on ${chain} and keep the position open.`;
  };

  // One farm step, written out as "action. Cost: ... . Time: ... .",
  // kept short, and never left as a bare fragment.
  const renderStep = (step) => {
    let line = step.text + " Cost: " + step.cost + ". Time: " + step.time + ".";
    if (line.length > 600) {
      line = line.slice(0, 596) + "...";
    }
    if (line.length < 20) {
      line += " Hold the position and check the protocol's own page.";
    }
    return line;
  };

  // The whole farm plan for one protocol, as rendered step strings.
  const farmPlan = (protocol) => {
    const chain = firstChain(protocol);
    const stake = stakeFor(protocol);
    const hold = holdFor(protocol.age_days);
    const gas = stake >= 150 ? 8 : 4;
    const plan = [
      {
        text: "Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.",
        cost: "under $3 of gas for the first transaction",
        time: "5 minutes",
      },
      {
        text: actionLine(protocol, stake, chain),
        cost: `$${stake} of capital and about $${gas} of gas`,
        time: "15 minutes to set up",
      },
      {
        text: "Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.",
        cost: "about $2 of gas a week",
        time: "10 minutes a week",
      },
      {
        text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
        cost: `the $${stake} stays in the position`,
        time: `${hold} days`,
      },
      {
        text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.",
        cost: "no fee to check, and never pay to claim",
        time: "10 minutes",
      },
      {
        text: "Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.",
        cost: "nothing but the log",
        time: "5 minutes",
      },
    ];
    // Same mirror step as main.ts: a protocol on two or more chains gets
    // a smaller second position, so the farm is not tied to one chain.
    if (protocol.chains && protocol.chains.length >= 2) {
      const mirror = Math.max(25, Math.round(stakeFor(protocol) / 4));
      plan.splice(2, 0, {
        text: `Mirror a smaller position of about $${mirror} on ${protocol.chains[1]}, the protocol's second chain, so the farm is not tied to one chain alone.`,
        cost: `about $${mirror} of capital and about $3 of gas`,
        time: "10 minutes to set up",
      });
    }
    return plan.map(renderStep);
  };

  // -- The address bar ----------------------------------------------------
  //
  // The search, the filters and the open detail are kept in the hash, so
  // a link to the page can carry them and the back button still works.

  const readHash = () => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) {
      return;
    }
    const params = new URLSearchParams(hash);
    if (params.get("q")) {
      view.query = params.get("q");
    }
    if (params.get("p")) {
      view.selectedSlug = params.get("p");
    }
    if (params.get("category")) {
      view.category = params.get("category");
    }
    if (params.get("chain")) {
      view.chain = params.get("chain");
    }
  };

  const writeHash = () => {
    const params = new URLSearchParams();
    if (view.query) {
      params.set("q", view.query);
    }
    if (view.category !== "all") {
      params.set("category", view.category);
    }
    if (view.chain !== "all") {
      params.set("chain", view.chain);
    }
    if (view.selectedSlug) {
      params.set("p", view.selectedSlug);
    }
    const next = params.toString();
    if (next) {
      window.history.replaceState(null, "", "#" + next);
    } else {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }
  };

  // -- Filtering and sorting ----------------------------------------------

  // The rows that survive the reader's search and filters.
  const visibleRows = () => {
    const needle = view.query.trim().toLowerCase();
    return RADAR.rows.filter((row) => {
      if (view.category !== "all" && row.category !== view.category) {
        return false;
      }
      if (view.chain !== "all" && !(row.chains || []).includes(view.chain)) {
        return false;
      }
      if (!needle) {
        return true;
      }
      const haystack = [
        row.name,
        row.slug,
        row.category,
        (row.chains || []).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.indexOf(needle) >= 0;
    });
  };

  // The filtered rows in the reader's chosen order, ties broken by slug.
  const orderedRows = (list) => {
    const key = view.sortKey;
    return list.slice().sort((a, b) => {
      let left;
      let right;
      if (key === "name") {
        left = a.name.toLowerCase();
        right = b.name.toLowerCase();
      } else if (key === "tvl") {
        left = a.tvl_usd;
        right = b.tvl_usd;
      } else if (key === "growth") {
        left = a.change_7d === null ? -Infinity : a.change_7d;
        right = b.change_7d === null ? -Infinity : b.change_7d;
      } else if (key === "mult") {
        left = a.comparable_multiple;
        right = b.comparable_multiple;
      } else if (key === "age") {
        left = a.age_days === null ? Infinity : a.age_days;
        right = b.age_days === null ? Infinity : b.age_days;
      } else {
        left = a.implied_value_usd;
        right = b.implied_value_usd;
      }
      if (left < right) {
        return -view.sortDir;
      }
      if (left > right) {
        return view.sortDir;
      }
      if (a.slug < b.slug) {
        return -1;
      }
      if (a.slug > b.slug) {
        return 1;
      }
      return 0;
    });
  };

  // -- The page's sections -------------------------------------------------

  const topBar = () =>
    buildNode(
      "header",
      { class: "top" },
      buildNode(
        "div",
        { class: "brand" },
        buildNode("span", { class: "mark" }),
        buildNode("span", { class: "brand-name", text: "Token Radar" }),
      ),
      buildNode(
        "div",
        { class: "top-meta" },
        buildNode("span", { text: "Snapshot " + RADAR.as_of }),
        buildNode("span", { text: "DefiLlama protocol index" }),
        buildNode("span", { text: RADAR.model_version + " model" }),
      ),
    );

  const intro = () => {
    const floorMillions = Math.round(RADAR.floor_usd / 1e6);
    return buildNode(
      "section",
      { class: "lede" },
      buildNode(
        "div",
        null,
        buildNode("h1", {
          text:
            RADAR.watchlist_size +
            " watchlist protocols, ranked by implied value",
        }),
        buildNode("p", {
          text:
            "The watchlist is the floor: every protocol with at least $" +
            floorMillions +
            "M of TVL and no token on record. The early radar adds " +
            RADAR.early_size +
            " pre-token protocols below that floor. Implied value is a model, not a promise.",
        }),
      ),
      buildNode(
        "div",
        { class: "facts" },
        buildNode(
          "div",
          { class: "fact" },
          buildNode("span", { text: "Watchlist covered" }),
          buildNode("b", {
            text: RADAR.watchlist_size + " / " + RADAR.watchlist_size,
          }),
        ),
        buildNode(
          "div",
          { class: "fact" },
          buildNode("span", { text: "Pre-token rows scored" }),
          buildNode("b", { text: String(RADAR.board_size) }),
        ),
        buildNode(
          "div",
          { class: "fact" },
          buildNode("span", { text: "Early rows below the floor" }),
          buildNode("b", { text: String(RADAR.early_size) }),
        ),
        buildNode(
          "div",
          { class: "fact" },
          buildNode("span", { text: "Live-token protocols set aside" }),
          buildNode("b", { text: String(RADAR.live_size) }),
        ),
        buildNode(
          "div",
          { class: "fact" },
          buildNode("span", { text: "Live median mcap / TVL" }),
          buildNode("b", {
            text:
              RADAR.overall_multiple +
              "x (" +
              RADAR.overall_n +
              " live tokens)",
          }),
        ),
      ),
    );
  };

  const filterBar = () => {
    const categories = Array.from(
      new Set(RADAR.rows.map((row) => row.category || "Other")),
    ).sort();
    const chains = Array.from(
      new Set(
        RADAR.rows.reduce(
          (acc, row) => acc.concat(row.chains || []),
          [],
        ),
      ),
    ).sort();
    const search = buildNode("input", {
      type: "search",
      id: "q",
      placeholder: "Search name, category or chain",
      value: view.query,
      "aria-label": "Search the board",
    });
    search.addEventListener("input", () => {
      view.query = search.value;
      writeHash();
      render();
    });
    const categorySelect = buildNode(
      "select",
      { id: "category", "aria-label": "Filter by category" },
      buildNode("option", { value: "all", text: "All categories" }),
      categories.map((category) =>
        buildNode("option", {
          value: category,
          text: category,
          selected: category === view.category ? "selected" : null,
        }),
      ),
    );
    categorySelect.addEventListener("change", () => {
      view.category = categorySelect.value;
      writeHash();
      render();
    });
    const chainSelect = buildNode(
      "select",
      { id: "chain", "aria-label": "Filter by chain" },
      buildNode("option", { value: "all", text: "All chains" }),
      chains.map((chain) =>
        buildNode("option", {
          value: chain,
          text: chain,
          selected: chain === view.chain ? "selected" : null,
        }),
      ),
    );
    chainSelect.addEventListener("change", () => {
      view.chain = chainSelect.value;
      writeHash();
      render();
    });
    const tabButton = (tab, label) =>
      buildNode("button", {
        type: "button",
        "aria-pressed": view.tab === tab ? "true" : "false",
        text: label,
        onclick: () => {
          view.tab = tab;
          render();
        },
      });
    let countText;
    if (view.tab === "pre-token") {
      countText = visibleRows().length + " rows shown";
    } else if (view.tab === "live") {
      countText = RADAR.live.length + " live-token protocols";
    } else {
      countText = (RADAR.comparables || []).length + " categories priced";
    }
    return buildNode(
      "div",
      { class: "controls" },
      buildNode(
        "div",
        { class: "field" },
        buildNode("label", { for: "q", text: "Search" }),
        search,
      ),
      buildNode(
        "div",
        { class: "field" },
        buildNode("label", { for: "category", text: "Category" }),
        categorySelect,
      ),
      buildNode(
        "div",
        { class: "field" },
        buildNode("label", { for: "chain", text: "Chain" }),
        chainSelect,
      ),
      buildNode(
        "div",
        { class: "field" },
        buildNode("span", { class: "sub", text: "View" }),
        buildNode(
          "div",
          { class: "tabs" },
          tabButton("pre-token", "Pre-token"),
          tabButton("live", "Live token"),
          tabButton("comparables", "Comparables"),
        ),
      ),
      buildNode("span", { class: "count", text: countText }),
    );
  };

  // One sortable column heading: clicking it sorts by that column, and
  // clicking again reverses the direction.
  const sortHeading = (key, label) =>
    buildNode(
      "th",
      { scope: "col" },
      buildNode(
        "button",
        {
          type: "button",
          onclick: () => {
            if (view.sortKey === key) {
              view.sortDir = -view.sortDir;
            } else {
              view.sortKey = key;
              view.sortDir = -1;
            }
            render();
          },
        },
        label,
        view.sortKey === key
          ? buildNode("span", {
              "aria-hidden": "true",
              text: view.sortDir < 0 ? " v" : " ^",
            })
          : null,
      ),
    );

  // The pre-token board: one row per protocol, strongest implied value
  // first, with a bar showing each row against the strongest row.
  const boardPanel = () => {
    const list = orderedRows(visibleRows());
    if (list.length === 0) {
      return buildNode(
        "div",
        { class: "panel" },
        buildNode(
          "div",
          { class: "empty" },
          buildNode("h2", { text: "No protocol matches that filter" }),
          buildNode("p", {
            text: "Clear the search or pick another category to see the board again.",
          }),
          buildNode("button", {
            class: "button primary",
            type: "button",
            text: "Clear filters",
            onclick: () => {
              view.query = "";
              view.category = "all";
              view.chain = "all";
              writeHash();
              render();
            },
          }),
        ),
      );
    }
    const strongest = list[0].implied_value_usd || 1;
    const body = buildNode("tbody");
    list.forEach((row) => {
      const growthText = row.change_7d === null ? "n/a" : percent(row.change_7d);
      const growthClass =
        row.change_7d === null ? "" : row.change_7d >= 0 ? "pos" : "neg";
      const chainText =
        row.chains && row.chains.length
          ? row.chains.slice(0, 2).join(", ")
          : "an unnamed chain";
      const barWidth = Math.max(
        3,
        Math.round((row.implied_value_usd / strongest) * 100),
      );
      const tableRow = buildNode(
        "tr",
        {
          "data-selected": view.selectedSlug === row.slug ? "true" : "false",
          tabindex: "0",
          onclick: () => openDetail(row.slug),
          onkeydown: (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openDetail(row.slug);
            }
          },
        },
        buildNode("td", { class: "num", text: String(row.rank) }),
        buildNode(
          "td",
          null,
          buildNode(
            "div",
            { class: "name" },
            buildNode("b", { text: row.name }),
            buildNode("span", {
              class: "sub",
              text: (row.category || "Other") + " on " + chainText,
            }),
          ),
        ),
        buildNode("td", { class: "num", text: money(row.tvl_usd) }),
        buildNode("td", {
          class: "num",
          text: row.comparable_multiple.toFixed(2) + "x",
        }),
        buildNode("td", { class: "num " + growthClass, text: growthText }),
        buildNode("td", { class: "num", text: ageLabel(row.age_days) }),
        buildNode(
          "td",
          null,
          buildNode(
            "div",
            { class: "implied" },
            buildNode(
              "div",
              { class: "bar", "aria-hidden": "true" },
              buildNode("i", { style: "width:" + barWidth + "%" }),
            ),
            buildNode("span", {
              class: "num",
              text: money(row.implied_value_usd),
            }),
          ),
        ),
        buildNode("td", null, buildNode("span", { class: "status", text: "no token" })),
      );
      body.appendChild(tableRow);
    });
    return buildNode(
      "div",
      { class: "panel" },
      buildNode(
        "div",
        { class: "table-wrap" },
        buildNode(
          "table",
          null,
          buildNode("caption", {
            class: "sub",
            text: "Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.",
          }),
          buildNode(
            "thead",
            null,
            buildNode(
              "tr",
              null,
              sortHeading("implied", "Rank"),
              sortHeading("name", "Protocol"),
              sortHeading("tvl", "TVL"),
              sortHeading("mult", "xTVL"),
              sortHeading("growth", "7d"),
              sortHeading("age", "Age"),
              sortHeading("implied", "Implied value"),
              buildNode("th", { scope: "col", text: "Token" }),
            ),
          ),
          body,
        ),
      ),
    );
  };

  // The live-token protocols: their market caps are facts, not a model,
  // so they sit beside the board with the multiple their category lends.
  const livePanel = () => {
    const body = buildNode("tbody");
    RADAR.live.forEach((row) => {
      const comparable = comparableFor(row.category);
      const chainText =
        row.chains && row.chains.length
          ? row.chains.slice(0, 2).join(", ")
          : "an unnamed chain";
      const growthClass =
        row.change_7d !== null && row.change_7d >= 0 ? "pos" : "neg";
      body.appendChild(
        buildNode(
          "tr",
          null,
          buildNode("td", { class: "num", text: "live" }),
          buildNode(
            "td",
            null,
            buildNode(
              "div",
              { class: "name" },
              buildNode("b", { text: row.name }),
              buildNode("span", {
                class: "sub",
                text: (row.category || "Other") + " on " + chainText,
              }),
            ),
          ),
          buildNode("td", { class: "num", text: money(row.tvl_usd) }),
          buildNode("td", {
            class: "num " + growthClass,
            text: percent(row.change_7d),
          }),
          buildNode("td", { class: "num", text: money(row.mcap_usd) }),
          buildNode("td", {
            class: "num",
            text: row.multiple === null ? "n/a" : row.multiple.toFixed(2) + "x",
          }),
          buildNode("td", {
            class: "num",
            text: comparable ? comparable.multiple_used.toFixed(2) + "x" : "n/a",
          }),
          buildNode("td", null, buildNode("span", { class: "status", text: "already trades" })),
        ),
      );
    });
    return buildNode(
      "div",
      { class: "panel" },
      buildNode(
        "div",
        { class: "table-wrap" },
        buildNode(
          "table",
          null,
          buildNode("caption", {
            class: "sub",
            text: "Token live: these protocols already trade, so their market cap is a fact, not a model. Their own mcap / TVL sits beside the multiple their category lends to pre-token rows. They are set aside from the pre-token ranking.",
          }),
          buildNode(
            "thead",
            null,
            buildNode(
              "tr",
              null,
              buildNode("th", { scope: "col", text: "Status" }),
              buildNode("th", { scope: "col", text: "Protocol" }),
              buildNode("th", { scope: "col", text: "TVL" }),
              buildNode("th", { scope: "col", text: "7d" }),
              buildNode("th", { scope: "col", text: "Market cap" }),
              buildNode("th", { scope: "col", text: "mcap / TVL" }),
              buildNode("th", { scope: "col", text: "Category multiple" }),
              buildNode("th", { scope: "col", text: "Token" }),
            ),
          ),
          body,
        ),
      ),
    );
  };

  // How each category is priced, from the live tokens that support it.
  const comparablesPanel = () => {
    const body = buildNode("tbody");
    (RADAR.comparables || []).forEach((entry) => {
      let sourceLabel;
      if (entry.source === "category") {
        sourceLabel = "category median";
      } else if (entry.source === "category-shrunk") {
        sourceLabel = "shrunk to overall";
      } else {
        sourceLabel = "overall median";
      }
      body.appendChild(
        buildNode(
          "tr",
          null,
          buildNode("td", null, buildNode("b", { text: entry.category })),
          buildNode("td", { class: "num", text: String(entry.live_n) }),
          buildNode("td", {
            class: "num",
            text:
              entry.median_multiple === null
                ? "n/a"
                : entry.median_multiple.toFixed(2) + "x",
          }),
          buildNode("td", {
            class: "num",
            text: entry.multiple_used.toFixed(2) + "x",
          }),
          buildNode("td", null, buildNode("span", { class: "tag", text: sourceLabel })),
          buildNode("td", { class: "num", text: String(entry.board_rows) }),
        ),
      );
    });
    return buildNode(
      "div",
      { class: "panel" },
      buildNode(
        "div",
        { class: "table-wrap" },
        buildNode(
          "table",
          null,
          buildNode("caption", {
            class: "sub",
            text:
              "How each category is priced: the median mcap / TVL of its live-token protocols, shrunk toward the overall median of " +
              RADAR.overall_multiple +
              "x (" +
              RADAR.overall_n +
              " live tokens) when fewer than 5 live tokens support it, and the overall median when fewer than 3 do. Every multiple is clamped to 0.05x-1.00x, so one wild token cannot set a category.",
          }),
          buildNode(
            "thead",
            null,
            buildNode(
              "tr",
              null,
              buildNode("th", { scope: "col", text: "Category" }),
              buildNode("th", { scope: "col", text: "Live tokens" }),
              buildNode("th", { scope: "col", text: "Category median" }),
              buildNode("th", { scope: "col", text: "Multiple used" }),
              buildNode("th", { scope: "col", text: "How priced" }),
              buildNode("th", { scope: "col", text: "Board rows" }),
            ),
          ),
          body,
        ),
      ),
    );
  };

  // The model, explained in the open: one function of the snapshot
  // figures, priced off the tokens that already trade.
  const modelExplainer = () => {
    const model = RADAR.model;
    const formula =
      "implied = round( tvl_usd x comparable_multiple x (1 + clamp(change_7d, " +
      model.growth_floor +
      ", " +
      model.growth_cap +
      ") / 100 x " +
      model.growth_weight +
      ") x (" +
      model.maturity_floor +
      " + min(age_days, " +
      model.maturity_days +
      ") / " +
      model.maturity_days +
      " x " +
      model.maturity_range +
      ") x risk )";
    const explanation =
      "comparable_multiple is the median mcap / TVL of live-token protocols in the same category (overall median " +
      RADAR.overall_multiple +
      "x over " +
      RADAR.overall_n +
      " live tokens when the category has fewer than " +
      model.comparable_min_n +
      " of them; half category, half overall at 3-4), clamped to " +
      model.comparable_clamp_low +
      "x-" +
      model.comparable_clamp_high +
      "x. Medians, not means: one token trading at 400x TVL must not set its category. risk is " +
      model.risk_1chain +
      " on one chain, " +
      model.risk_2chain +
      " on two, " +
      model.risk_3chain +
      " on three or four, " +
      model.risk_5chain +
      " on five or more. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses " +
      model.unknown_age_days +
      " days. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown. This is an estimate, not a price, and it says nothing about whether or when a token is issued.";
    return buildNode(
      "section",
      { class: "panel model" },
      buildNode("h2", { text: "How implied value is computed" }),
      buildNode("p", {
        class: "sub",
        text: "Every row is scored by one function of the snapshot figures, priced off the tokens that already trade. No protocol name is special-cased, and no row is hand-picked.",
      }),
      buildNode("div", { class: "formula" }, formula),
      buildNode("p", { class: "sub", text: explanation }),
    );
  };

  // -- The detail view ----------------------------------------------------
  //
  // A dialog showing one protocol: its implied value broken into the
  // model's inputs, and its farm plan. Closing it clears the selection.

  const detailDialog = buildNode("dialog", {
    class: "detail",
    id: "detail",
    "aria-labelledby": "detail-title",
  });
  detailDialog.addEventListener("close", () => {
    view.selectedSlug = null;
    writeHash();
  });

  const openDetail = (slug) => {
    const row = RADAR.rows.filter((candidate) => candidate.slug === slug)[0];
    if (!row) {
      return;
    }
    view.selectedSlug = slug;
    writeHash();
    detailDialog.textContent = "";
    const steps = farmPlan(row);
    const chainList =
      row.chains && row.chains.length
        ? row.chains.join(", ")
        : "an unnamed chain";
    const recomputed = recomputeImplied(row, RADAR.model);
    const matchesBoard = recomputed === row.implied_value_usd;
    const checkNote =
      "Model " +
      RADAR.model_version +
      ": the same function scores every protocol. The page recomputes this row as " +
      money(recomputed) +
      (matchesBoard
        ? ", the same number board.json carries."
        : ", which differs from the board: the data would be stale.") +
      " This is an estimate, not a price.";
    detailDialog.appendChild(
      buildNode(
        "div",
        { class: "detail-head" },
        buildNode(
          "div",
          null,
          buildNode("span", {
            class: "brand-name",
            text: "Rank " + row.rank + " of " + RADAR.board_size,
          }),
          buildNode("h2", { id: "detail-title", text: row.name }),
          buildNode("p", {
            class: "sub",
            text: (row.category || "Other") + " on " + chainList,
          }),
        ),
        buildNode("button", {
          class: "close",
          type: "button",
          "aria-label": "Close details",
          text: "Close",
          onclick: () => detailDialog.close(),
        }),
      ),
    );
    const equationRow = (label, value) =>
      buildNode(
        "div",
        null,
        buildNode("span", { text: label }),
        buildNode("b", { class: "num", text: value }),
      );
    detailDialog.appendChild(
      buildNode(
        "section",
        { class: "detail-section" },
        buildNode("h3", { text: "Implied value" }),
        buildNode(
          "div",
          { class: "equation" },
          equationRow("TVL", money(row.tvl_usd)),
          equationRow(
            "Comparable multiple (" +
              (row.category || "no category") +
              ", " +
              row.comparable_n +
              " live, " +
              row.comparable_source +
              ")",
            row.comparable_multiple.toFixed(2) + "x",
          ),
          equationRow("Base value (TVL x multiple)", money(row.base_value_usd)),
          equationRow("Seven-day growth", percent(row.change_7d)),
          equationRow("Age with no token", ageLabel(row.age_days)),
          equationRow("Growth multiplier", String(row.growth_multiplier)),
          equationRow("Maturity multiplier", String(row.maturity_multiplier)),
          equationRow(
            "Chain risk (" + (row.chains || []).length + " chains)",
            String(row.risk_multiplier),
          ),
          equationRow("Implied value", money(row.implied_value_usd)),
        ),
        buildNode("p", { class: "sub", text: checkNote }),
      ),
    );
    detailDialog.appendChild(
      buildNode(
        "section",
        { class: "detail-section" },
        buildNode("h3", { text: "Farm plan" }),
        buildNode(
          "ol",
          { class: "steps" },
          steps.map((step) => {
            const marker = step.indexOf(" Cost: ");
            const action = marker >= 0 ? step.slice(0, marker) : step;
            const tail = marker >= 0 ? step.slice(marker + 1) : "";
            return buildNode(
              "li",
              null,
              buildNode("b", { text: action }),
              buildNode("span", { class: "cost", text: tail }),
            );
          }),
        ),
      ),
    );
    if (typeof detailDialog.showModal === "function") {
      if (!detailDialog.open) {
        detailDialog.showModal();
      }
    } else {
      detailDialog.setAttribute("open", "");
    }
  };

  // -- Putting the page together ------------------------------------------

  const render = () => {
    boardRoot.textContent = "";
    const shell = buildNode("div", { class: "shell" });
    shell.appendChild(topBar());
    shell.appendChild(intro());
    shell.appendChild(filterBar());
    if (view.tab === "pre-token") {
      shell.appendChild(boardPanel());
    } else if (view.tab === "live") {
      shell.appendChild(livePanel());
    } else {
      shell.appendChild(comparablesPanel());
    }
    if (view.tab === "pre-token" || view.tab === "comparables") {
      shell.appendChild(modelExplainer());
    }
    boardRoot.appendChild(shell);
    boardRoot.setAttribute("aria-busy", "false");
    if (!detailDialog.isConnected) {
      boardRoot.appendChild(detailDialog);
    }
    if (view.selectedSlug) {
      openDetail(view.selectedSlug);
    }
  };

  readHash();
  render();
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && detailDialog.open) {
      detailDialog.close();
    }
  });
})();
