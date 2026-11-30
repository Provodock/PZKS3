const TESTS = [
    "a-b*c+k",
    "A - B*c - L*k*2 + D*t/d*y - H + Q*3 - J*(w-1)/r + P",
    "A-B*c-J*(d*t*j-u*t+c*r-1+w-k/q+m*(n-k*s+z*(y+u*p-y/r-5)+x+t/2))/r+P",
    "a + b*c + d + e*f*g + h*i + j*(k + L + m*(n-p*q+r) - s*t)",
    "exp(sin(a+b/2-pi)+a*cos(a*pi+b*pi/3-w+k*t)-5+log(2.72)/T-1)+2048+a+b*c+log(t-1)-2*log(Q)-8*d/dt*exp(t/2+H)-sin(a)/cos(a)",
    "a + b*c + d"
];

function setTest(idx) {
    document.getElementById("exprInput").value = TESTS[idx];
    run();
}

function tokenize(input) {
    const tokens = [];
    let i = 0;
    while (i < input.length) {
        const ch = input[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1]))) {
            let num = "";
            while (i < input.length && /[0-9.]/.test(input[i])) num += input[i++];
            tokens.push({ type: "NUM", value: num });
            continue;
        }
        if (/[a-zA-Z_]/.test(ch)) {
            let id = "";
            while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) id += input[i++];
            tokens.push({ type: "ID", value: id });
            continue;
        }
        if ("+-*/(),".includes(ch)) {
            tokens.push({ type: ch, value: ch });
            i++;
            continue;
        }
        throw new Error(`Невідомий символ '${ch}' на позиції ${i}`);
    }
    return tokens;
}

function parseExpression(input) {
    const tokens = tokenize(input);
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = (expected) => {
        const t = tokens[pos];
        if (!t || (expected && t.type !== expected)) {
            throw new Error(`Очікувався '${expected}', отримано '${t ? t.value : "кінець рядка"}'`);
        }
        pos++;
        return t;
    };

    function parseAddSub() {
        let node = parseMulDiv();
        while (peek() && (peek().type === "+" || peek().type === "-")) {
            const op = consume().type;
            const right = parseMulDiv();
            node = { type: "Binary", op, left: node, right };
        }
        return node;
    }

    function parseMulDiv() {
        let node = parseUnary();
        while (peek() && (peek().type === "*" || peek().type === "/")) {
            const op = consume().type;
            const right = parseUnary();
            node = { type: "Binary", op, left: node, right };
        }
        return node;
    }

    function parseUnary() {
        if (peek() && (peek().type === "+" || peek().type === "-")) {
            const op = consume().type;
            const arg = parseUnary();
            return op === "+" ? arg : { type: "Unary", op: "-", arg };
        }
        return parsePrimary();
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new Error("Неочікуваний кінець виразу");
        if (t.type === "NUM") { consume(); return { type: "Num", value: t.value }; }
        if (t.type === "ID") {
            consume();
            if (peek() && peek().type === "(") {
                consume("(");
                const args = [];
                if (peek() && peek().type !== ")") {
                    args.push(parseAddSub());
                    while (peek() && peek().type === ",") {
                        consume(",");
                        args.push(parseAddSub());
                    }
                }
                consume(")");
                return { type: "Call", name: t.value, args };
            }
            return { type: "Var", value: t.value };
        }
        if (t.type === "(") {
            consume("(");
            const node = parseAddSub();
            consume(")");
            return node;
        }
        throw new Error(`Неочікуваний токен '${t.value}'`);
    }

    const ast = parseAddSub();
    if (pos < tokens.length) throw new Error(`Зайвий токен '${tokens[pos].value}'`);
    return ast;
}

function getHeight(node) {
    if (node.type === "Num" || node.type === "Var") return 0;
    if (node.type === "Unary") return getHeight(node.arg) + 1;
    if (node.type === "Call") {
        const maxArg = node.args.length ? Math.max(...node.args.map(getHeight)) : 0;
        return maxArg + 1;
    }
    return Math.max(getHeight(node.left), getHeight(node.right)) + 1;
}

function collectAdditive(node, sign = 1, list = []) {
    if (node.type === "Binary" && (node.op === "+" || node.op === "-")) {
        collectAdditive(node.left, sign, list);
        collectAdditive(node.right, node.op === "+" ? sign : -sign, list);
    } else if (node.type === "Unary" && node.op === "-") {
        collectAdditive(node.arg, -sign, list);
    } else {
        list.push({ sign, node: optimizeCommutative(node) });
    }
    return list;
}

function collectMultiplicative(node, isDiv = false, list = []) {
    if (node.type === "Binary" && (node.op === "*" || node.op === "/")) {
        collectMultiplicative(node.left, isDiv, list);
        collectMultiplicative(node.right, node.op === "*" ? isDiv : !isDiv, list);
    } else {
        list.push({ sign: isDiv ? -1 : 1, node: optimizeCommutative(node) });
    }
    return list;
}

function combineCommutative(items, posOp, negOp) {
    let pool = items.map(it => ({ sign: it.sign, node: it.node, h: getHeight(it.node) }));

    while (pool.length > 1) {
        pool.sort((a, b) => (a.h - b.h) || (b.sign - a.sign));

        const first = pool.shift();
        const second = pool.shift();

        let combined;
        if (first.sign === 1 && second.sign === 1) {
            combined = { sign: 1, node: { type: "Binary", op: posOp, left: first.node, right: second.node } };
        } else if (first.sign === 1 && second.sign === -1) {
            combined = { sign: 1, node: { type: "Binary", op: negOp, left: first.node, right: second.node } };
        } else if (first.sign === -1 && second.sign === 1) {
            combined = { sign: 1, node: { type: "Binary", op: negOp, left: second.node, right: first.node } };
        } else {
            // (-A, -B) -> -(A + B) або (/A, /B) -> /(A * B)
            combined = { sign: -1, node: { type: "Binary", op: posOp, left: first.node, right: second.node } };
        }
        combined.h = getHeight(combined.node);
        pool.push(combined);
    }

    const res = pool[0];
    if (res.sign === -1) {
        if (posOp === "+") return { type: "Unary", op: "-", arg: res.node };
        return { type: "Binary", op: "/", left: { type: "Num", value: "1" }, right: res.node };
    }
    return res.node;
}

function optimizeCommutative(node) {
    if (node.type === "Num" || node.type === "Var") return node;
    if (node.type === "Call") {
        return { type: "Call", name: node.name, args: node.args.map(optimizeCommutative) };
    }
    if (node.type === "Unary") {
        const terms = collectAdditive(node);
        return combineCommutative(terms, "+", "-");
    }
    if (node.type === "Binary" && (node.op === "+" || node.op === "-")) {
        const terms = collectAdditive(node);
        return combineCommutative(terms, "+", "-");
    }
    if (node.type === "Binary" && (node.op === "*" || node.op === "/")) {
        const factors = collectMultiplicative(node);
        return combineCommutative(factors, "*", "/");
    }
    return node;
}

function toFlatCommutativeString(node) {
    if (node.type === "Num" || node.type === "Var") return node.value;
    if (node.type === "Call") {
        return `${node.name}(${node.args.map(toFlatCommutativeString).join(", ")})`;
    }
    if (node.type === "Binary" && (node.op === "+" || node.op === "-")) {
        const terms = collectAdditive(node);
        terms.sort((a, b) => (getHeight(a.node) - getHeight(b.node)) || (b.sign - a.sign));
        return terms.map((t, idx) => {
            const s = toFlatCommutativeString(t.node);
            if (idx === 0) return t.sign === -1 ? `-${s}` : s;
            return t.sign === -1 ? ` - ${s}` : ` + ${s}`;
        }).join("");
    }
    if (node.type === "Binary" && (node.op === "*" || node.op === "/")) {
        const factors = collectMultiplicative(node);
        factors.sort((a, b) => (getHeight(a.node) - getHeight(b.node)) || (b.sign - a.sign));
        return factors.map((f, idx) => {
            let s = toFlatCommutativeString(f.node);
            if (f.node.type === "Binary" && (f.node.op === "+" || f.node.op === "-")) s = `(${s})`;
            if (idx === 0) return f.sign === -1 ? `1 / ${s}` : s;
            return f.sign === -1 ? ` / ${s}` : ` * ${s}`;
        }).join("");
    }
    if (node.type === "Unary") return `-${toFlatCommutativeString(node.arg)}`;
    return "";
}

function toParenthesizedString(node) {
    if (node.type === "Num" || node.type === "Var") return node.value;
    if (node.type === "Unary") return `(-${toParenthesizedString(node.arg)})`;
    if (node.type === "Call") return `${node.name}(${node.args.map(toParenthesizedString).join(", ")})`;
    return `(${toParenthesizedString(node.left)} ${node.op} ${toParenthesizedString(node.right)})`;
}

function analyzeTiers(root) {
    let opCounter = 0;
    const tiers = {};

    function walk(node) {
        if (node.type === "Num" || node.type === "Var") {
            return { level: 0, label: node.value };
        }
        if (node.type === "Unary") {
            const child = walk(node.arg);
            const level = child.level + 1;
            const id = `R${++opCounter}`;
            (tiers[level] ||= []).push(`${id} = -${child.label}`);
            return { level, label: id };
        }
        if (node.type === "Call") {
            const argRes = node.args.map(walk);
            const level = (argRes.length ? Math.max(...argRes.map(a => a.level)) : 0) + 1;
            const id = `R${++opCounter}`;
            (tiers[level] ||= []).push(`${id} = ${node.name}(${argRes.map(a => a.label).join(", ")})`);
            return { level, label: id };
        }
        const l = walk(node.left);
        const r = walk(node.right);
        const level = Math.max(l.level, r.level) + 1;
        const id = `R${++opCounter}`;
        (tiers[level] ||= []).push(`${id} = ${l.label} ${node.op} ${r.label}`);
        return { level, label: id };
    }

    walk(root);
    const levels = Object.keys(tiers).map(Number).sort((a, b) => a - b);
    const height = levels.length ? levels[levels.length - 1] : 0;
    const maxWidth = levels.length ? Math.max(...levels.map(l => tiers[l].length)) : 0;
    const text = levels.map(l => `Ярус ${l} (${tiers[l].length} оп.):\n  ` + tiers[l].join("\n  ")).join("\n\n");
    return { height, maxWidth, ops: opCounter, text };
}

function renderSVG(root) {
    const nodes = [];
    const edges = [];
    let leafX = 0;
    const dx = 54, dy = 68;

    function layout(node, depth = 0) {
        let children = [];
        let label = "";
        let isOp = true;

        if (node.type === "Num" || node.type === "Var") {
            label = node.value;
            isOp = false;
        } else if (node.type === "Unary") {
            label = "u-";
            children = [node.arg];
        } else if (node.type === "Call") {
            label = node.name + "()";
            children = node.args;
        } else {
            label = node.op;
            children = [node.left, node.right];
        }

        let x;
        const childCoords = children.map(c => layout(c, depth + 1));
        if (childCoords.length === 0) {
            x = leafX * dx + 40;
            leafX++;
        } else {
            x = (childCoords[0].x + childCoords[childCoords.length - 1].x) / 2;
        }
        const y = depth * dy + 36;
        const cur = { x, y, label, isOp };
        nodes.push(cur);
        for (const ch of childCoords) edges.push({ x1: x, y1: y, x2: ch.x, y2: ch.y });
        return cur;
    }

    layout(root);
    const width = Math.max(400, leafX * dx + 60);
    const height = Math.max(200, (Math.max(...nodes.map(n => n.y)) + 50));

    const edgeSvg = edges.map(e =>
        `<line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" stroke="#94a3b8" stroke-width="2" />`
    ).join("");

    const nodeSvg = nodes.map(n => {
        const fill = n.isOp ? "#2563eb" : "#f1f5f9";
        const stroke = n.isOp ? "#1d4ed8" : "#64748b";
        const textCol = n.isOp ? "#ffffff" : "#0f172a";
        const r = n.label.length > 3 ? 24 : 18;
        return `
      <circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2" />
      <text x="${n.x}" y="${n.y + 4}" text-anchor="middle" font-family="Consolas, monospace" font-size="12" font-weight="bold" fill="${textCol}">${n.label}</text>
    `;
    }).join("");

    return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${edgeSvg}${nodeSvg}</svg>`;
}

function switchTab(tab) {
    ["after", "before", "tiers"].forEach(t => {
        document.getElementById("view" + t[0].toUpperCase() + t.slice(1)).style.display = (t === tab) ? "block" : "none";
        document.getElementById("tab" + t[0].toUpperCase() + t.slice(1) + "Btn").classList.toggle("active", t === tab);
    });
}

function run() {
    const errBox = document.getElementById("errorContainer");
    const resSec = document.getElementById("resultSection");
    errBox.innerHTML = "";
    try {
        const input = document.getElementById("exprInput").value.trim();
        if (!input) throw new Error("Введіть арифметичний вираз");

        const astBefore = parseExpression(input);
        const astAfter = optimizeCommutative(astBefore);

        const before = analyzeTiers(astBefore);
        const after = analyzeTiers(astAfter);

        document.getElementById("beforeStats").textContent =
            `Ярусів: ${before.height} | Макс. ширина: ${before.maxWidth} | Оп.: ${before.ops}`;
        document.getElementById("afterStats").textContent =
            `Ярусів: ${after.height} | Макс. ширина: ${after.maxWidth} | Оп.: ${after.ops}`;

        const diff = before.height - after.height;
        const pct = before.height ? Math.round((diff / before.height) * 100) : 0;
        document.getElementById("gainStats").textContent =
            diff > 0 ? `-${diff} ярус(ів) (${pct}%)` : "Висота вже мінімальна";

        document.getElementById("flatExprOut").textContent = toFlatCommutativeString(astBefore);
        document.getElementById("treeExprOut").textContent = toParenthesizedString(astAfter);

        document.getElementById("viewAfter").innerHTML = renderSVG(astAfter);
        document.getElementById("viewBefore").innerHTML = renderSVG(astBefore);
        document.getElementById("tiersBefore").textContent = before.text;
        document.getElementById("tiersAfter").textContent = after.text;

        resSec.style.display = "block";
    } catch (e) {
        resSec.style.display = "none";
        errBox.innerHTML = `<div class="error-box">Помилка: ${e.message}</div>`;
    }
}
run();