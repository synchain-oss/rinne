# SPDX-License-Identifier: GPL-3.0-or-later
# Derived from synchain-oss/scvb; see upstream/web.json
"""字体名称门禁：改名是否改干净、OFL-1.1 的保留字体名与署名义务。

Rinne Sans 由 Source Sans 3 子集化后改名，Rinne Mono 由 DM Mono 子集化后改名。Source Sans 3 与 Noto Sans SC 的保留字体名
都是 "Source"（写在各自的版权行里），分发名不得使用它（OFL-1.1 第 3 条）；DM Mono 没有保留字体名，改名是为了让 CSS 族名
不随上游变。改了名的就要改干净：name 表里除版权与商标记录外不得再出现上游族名与保留字体名，否则装进系统或被开发者工具读出来的
名字前后不一，带保留字体名的还违反许可。第 2 条要求每份拷贝都带版权声明与许可证，所以每个字体文件的 nameID 0（版权）、
13（许可证声明）、14（许可证网址）都必须在，并且版权行要与 REUSE.toml 里该文件的登记逐字一致。

判据：
  1. fetch_fonts.OUTPUTS 的每个 woff2 都存在、能打开；
  2. 有登记名的字体（全部都有）：nameID 1、4、6、16、17 与 fetch_fonts.OUTPUTS 登记的名字一致（非 RIBBI 样式的 nameID 1 为「族名 样式」）；
     改了名的（Rinne Sans 与 Rinne Mono）另要求版权与商标之外的所有 name 记录（含 nameID 3、25）都不提上游族名，
     也不含该家族的保留字体名（都忽略大小写与空白，"DMMono"、"SourceSans3" 也算）；
  3. 所有字体：nameID 0、13、14 存在且非空；除 0、7 外的每条记录都不含该家族的保留字体名；
  4. REUSE.toml 里每个字体文件都有一个块，版权行与 nameID 0 去掉 "Copyright"、"(c)"、"©" 前缀后逐字相同。
  5. check-text-fit.py 里手抄的 U+202F 前进宽度与字体里的真实值一致（容差 0.005 em；Rinne Sans 是可变字体，
     界面用到的 400、500、600 三档都核）。
  6. Rinne Sans 是可变字体，只有 wght 一条轴，范围为 400 到 600。
  7. 字体里其他表按编号引用的 name 记录（命名实例、STAT、特性名）都在 name 表里。
用法：python scripts/check-font-names.py [--self-test]
"""

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, HERE)

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

try:
    from fontTools.ttLib import TTFont
except ImportError:
    sys.exit("!! 缺 fontTools：pip install fonttools brotli（缺依赖必须判红，不能判绿）")

import fetch_fonts as ff

# 各文件的保留字体名：Source 来自 Source Sans 3 与 Noto Sans SC 的版权行；Space Grotesk、DM Mono 没有
RESERVED = {
    "RinneSans.woff2": "Source",
    "RinneMono.woff2": None,
    "NotoSansSC.woff2": "Source",
    "SpaceGrotesk.woff2": None,
}


def registry_problems(reserved, outputs):
    """RESERVED 与 fetch_fonts.OUTPUTS 的文件必须一一对应：多产出一个文件而这里没登记，它就逃过了全部判据。"""
    want = {o[0] for o in outputs}
    return ["%s：fetch_fonts.OUTPUTS 产出它，RESERVED 没登记" % f for f in sorted(want - set(reserved))] + [
        "%s：RESERVED 登记了，fetch_fonts.OUTPUTS 不产出" % f for f in sorted(set(reserved) - want)
    ]


def records(font):
    return [(r.nameID, r.toUnicode()) for r in font["name"].names]


def squash(text):
    """忽略大小写与空白的比较形式："DMMono-Medium" 里也能找到 "DM Mono"。"""
    return re.sub(r"\s+", "", text).casefold()


def strip_prefix(line):
    return re.sub(r"^(?:Copyright\s*)?(?:\(c\)|©)?\s*", "", line.strip(), flags=re.I)


def reuse_copyrights():
    """从 REUSE.toml 读出 {路径: 版权行}。只认 [[annotations]] 块里的 path 与 SPDX-FileCopyrightText。"""
    with open(os.path.join(ROOT, "REUSE.toml"), "r", encoding="utf-8") as f:
        text = f.read()
    out = {}
    for block in text.split("[[annotations]]")[1:]:
        c = re.search(r'^SPDX-FileCopyrightText\s*=\s*"((?:[^"\\]|\\.)*)"', block, re.M)
        p = re.search(r"^path\s*=\s*(\[[^\]]*\]|\"[^\"]*\")", block, re.M)
        if not (c and p):
            continue
        for path in re.findall(r'"([^"]+)"', p.group(1)):
            out[path] = c.group(1).replace('\\"', '"')
    return out


def load_text_fit():
    import importlib.util

    spec = importlib.util.spec_from_file_location("check_text_fit", os.path.join(HERE, "check-text-fit.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# 可变字体要核的字重：界面的 CSS 只请求 400、500、600（300 与 700 落到轴的两端，也是 400 与 600）
SANS_WEIGHTS = (400, 500, 600)
# 字重轴的两端就是界面用到的最细与最粗；换成静态字体或轴变窄，界面上的粗细层次会悄悄消失
SANS_WEIGHT_MIN, SANS_WEIGHT_MAX = SANS_WEIGHTS[0], SANS_WEIGHTS[-1]


def sans_axis_problem(font):
    if "fvar" not in font:
        return "RinneSans.woff2：必须是可变字体"
    axes = font["fvar"].axes
    if [axis.axisTag for axis in axes] != ["wght"]:
        return "RinneSans.woff2：必须只有 wght 一条轴"
    axis = axes[0]
    if (axis.minValue, axis.maxValue) != (SANS_WEIGHT_MIN, SANS_WEIGHT_MAX):
        return "RinneSans.woff2：wght 范围必须是 %d 到 %d" % (SANS_WEIGHT_MIN, SANS_WEIGHT_MAX)
    return None


def nnbsp_advances(font):
    """返回 [(字重或 None, U+202F 的前进宽度 em)]；静态字体只有一项，可变字体按 SANS_WEIGHTS 逐档实例化后量。
    没有这个字形返回 None。"""
    glyph = font.getBestCmap().get(0x202F)
    if glyph is None:
        return None
    upm = font["head"].unitsPerEm
    if "fvar" not in font:
        return [(None, font["hmtx"][glyph][0] / upm)]
    from fontTools.varLib import instancer

    return [
        (w, instancer.instantiateVariableFont(font, {"wght": w}, inplace=False)["hmtx"][glyph][0] / upm)
        for w in SANS_WEIGHTS
    ]


def nnbsp_problems(fonts_dir, expected, tolerance=0.005):
    """check-text-fit.py 里手抄的 U+202F 宽度（em）必须与字体里的真实前进宽度一致。
    expected 形如 {"sans": 0.12, "grotesk": 0.185}；等宽字体固定 0.6 em。check-text-fit.py 对 Rinne Sans 只用一个值，
    所以可变字体的每一档都要对得上。"""
    out = []
    files = [
        ("sans", "RinneSans.woff2"),
        ("grotesk", "SpaceGrotesk.woff2"),
        ("mono", "RinneMono.woff2"),
    ]
    for kind, fname in files:
        want = 0.6 if kind == "mono" else expected[kind]
        path = os.path.join(fonts_dir, fname)
        if not os.path.isfile(path):
            continue
        with TTFont(path) as font:  # 用完就关：Windows 上还开着的字体文件会让临时目录删不掉
            # 轴契约不满足时已由主门禁报错，无法按界面字重逐档量宽度。
            if kind == "sans" and sans_axis_problem(font):
                continue
            got = nnbsp_advances(font)
        if got is None:
            out.append("%s：没有 U+202F 的字形" % fname)
            continue
        for weight, adv in got:
            if abs(adv - want) > tolerance:
                at = "" if weight is None else "（wght=%d）" % weight
                out.append("%s%s：U+202F 的前进宽度是 %.3f em，check-text-fit.py 里写的是 %.3f em" % (fname, at, adv, want))
    return out


def find_problems(fonts_dir, reuse, nnbsp_expected=None, reserved=None):
    """检查 fonts_dir 里的全部字体文件，返回问题字符串数组。reuse 是 {路径: 版权行}；reserved 缺省为 RESERVED（自测才换）。"""
    reserved = RESERVED if reserved is None else reserved
    problems = registry_problems(reserved, ff.OUTPUTS)
    names = {o[0]: o[3] for o in ff.OUTPUTS}
    for fname in reserved:
        path = os.path.join(fonts_dir, fname)
        if not os.path.isfile(path):
            problems.append("%s：文件不存在" % fname)
            continue
        with TTFont(path) as font:
            recs = records(font)
            dangling = ff.missing_name_refs(font)
            if dangling:
                problems.append("%s：name 表缺仍被引用的记录：nameID %s" % (fname, dangling))
            if fname == "RinneSans.woff2":
                problem = sans_axis_problem(font)
                if problem:
                    problems.append(problem)
        by_id = {}
        for nid, val in recs:
            by_id.setdefault(nid, set()).add(val)
        rfn = reserved[fname]
        naming = names[fname]

        for nid, what in ((0, "版权"), (13, "许可证声明"), (14, "许可证网址")):
            if not any(v.strip() for v in by_id.get(nid, ())):
                problems.append("%s：缺 nameID %d（%s），OFL-1.1 第 2 条要求随分发物保留" % (fname, nid, what))
        upstream = None
        if naming:
            family, style, ps_name, upstream, _weight = naming
            ribbi = style in ("Regular", "Bold", "Italic", "Bold Italic")
            want = {1: family if ribbi else "%s %s" % (family, style), 4: "%s %s" % (family, style), 6: ps_name, 16: family, 17: style}
            for nid, expect in want.items():
                got = by_id.get(nid, set())
                # Regular 样式的字体可以没有排版族名与子族名（16、17），有就必须是登记的名字
                if nid in (16, 17) and not got and style == "Regular":
                    continue
                if got != {expect}:
                    problems.append("%s：nameID %d 应为 %r，实际 %r" % (fname, nid, expect, sorted(got)))
        # 独立于生成器复核豁免范围与名字，未改名的 Noto Sans SC 也要查所有记录。
        for nid, val in recs:
            if nid in (0, 7):
                continue
            if upstream and squash(upstream) in squash(val):
                problems.append("%s：nameID %d 残留上游族名 %r：%r" % (fname, nid, upstream, val))
            elif rfn and squash(rfn) in squash(val):
                problems.append("%s：nameID %d 含保留字体名 %r：%r" % (fname, nid, rfn, val))

        key = "web/fonts/" + fname
        line = next(iter(by_id.get(0, {""})))
        if key not in reuse:
            problems.append("%s：REUSE.toml 里没有这个字体文件的块" % fname)
        elif strip_prefix(line) != reuse[key].strip():
            problems.append("%s：REUSE.toml 版权行 %r 与 nameID 0 %r 不一致" % (fname, reuse[key], strip_prefix(line)))
    problems.extend(nnbsp_problems(fonts_dir, nnbsp_expected or load_text_fit().NNBSP_EM))
    return problems


def ref_id_problem(what, nid):
    """字体其他表引用的 name 编号应当是字体自用的（256 起）。更小的是 1、2、17 这类通用记录，删掉它会先撞上别的判据，
    「缺被引用的记录」的坏样例就证明不了什么。返回说明，编号合适时返回 None。"""
    if nid >= 256:
        return None
    return "坏样例的前提不再成立：%s 引用的 nameID 是 %d，小于 256；换一条引用字体自用编号的记录" % (what, nid)


def self_test():
    """每条判据都做一份被改坏的拷贝，必须变红；原件必须干净。"""
    import shutil
    import tempfile

    from fontTools.varLib import instancer

    fonts_dir = os.path.join(ROOT, "web", "fonts")
    reuse = reuse_copyrights()
    fails = []
    if find_problems(fonts_dir, reuse):
        fails.append("仓内字体应当干净")

    def mutated(fname, edit):
        tmp = tempfile.mkdtemp(prefix="rinne-fonts-")
        try:
            for f in RESERVED:
                shutil.copy(os.path.join(fonts_dir, f), tmp)
            font = TTFont(os.path.join(tmp, fname))
            try:
                edit(font)
                font.flavor = "woff2"
                font.save(os.path.join(tmp, fname))
            finally:
                font.close()  # Windows 上字体文件还开着时删不掉目录，ignore_errors 会把失败吞掉、留下残留
            return find_problems(tmp, reuse)
        finally:
            # rinne-delete-ok: tmp 是本函数 mkdtemp 新建的目录，变量没有被改过
            shutil.rmtree(tmp, onerror=lambda _f, p, e: print("临时目录没清掉：%s：%s" % (p, e[1]), file=sys.stderr))

    def set_name(nid, value):
        def edit(font):
            name = font["name"]
            found = False
            for r in name.names:
                if r.nameID == nid:
                    r.string = value
                    found = True
            if not found:
                name.setName(value, nid, 3, 1, 0x409)
        return edit

    def drop_name(nid):
        def edit(font):
            font["name"].names = [r for r in font["name"].names if r.nameID != nid]
        return edit

    def widen_nnbsp(font):
        glyph = font.getBestCmap()[0x202F]
        font["hmtx"][glyph] = (font["head"].unitsPerEm // 2, font["hmtx"][glyph][1])

    def pin_sans_weight(font):
        instancer.instantiateVariableFont(font, {"wght": 400}, inplace=True)

    def lower_sans_max(font):
        font["fvar"].axes[0].maxValue = 500

    axis_cases = [
        (pin_sans_weight, "RinneSans.woff2：必须是可变字体"),
        (lower_sans_max, "RinneSans.woff2：wght 范围必须是 400 到 600"),
    ]
    for edit, expected in axis_cases:
        if expected not in mutated("RinneSans.woff2", edit):
            fails.append("应报出字重轴契约错误：" + expected)

    def drop_ref(what, table, pick):
        """删掉某个表引用的那条 name 记录；返回 (改法, 期望的报错)。编号从字体里取，上游换版本改了编号也照样测得到。"""
        with TTFont(os.path.join(fonts_dir, "RinneSans.woff2")) as font:
            nid = pick(font[table])
        problem = ref_id_problem(what, nid)
        if problem:
            fails.append(problem)
        return drop_name(nid), "RinneSans.woff2：name 表缺仍被引用的记录：nameID %s" % [nid]

    if ref_id_problem("x", 256) or not ref_id_problem("x", 255):
        fails.append("被引用的 nameID 应当从 256 起才合适")
    ref_cases = [
        drop_ref("字重轴的名字", "fvar", lambda t: t.axes[0].axisNameID),
        drop_ref("命名实例的名字", "fvar", lambda t: t.instances[0].subfamilyNameID),
        drop_ref("STAT 的轴名", "STAT", lambda t: t.table.DesignAxisRecord.Axis[0].AxisNameID),
    ]
    for edit, expected in ref_cases:
        if expected not in mutated("RinneSans.woff2", edit):
            fails.append("应报出悬空的 name 引用：" + expected)

    cases = [
        ("族名被改回上游名", "RinneSans.woff2", set_name(1, "Source Sans 3")),
        ("PostScript 名漂回上游名", "RinneMono.woff2", set_name(6, "DMMono-Medium")),
        ("变体名前缀 nameID 25 残留不带空格的上游名", "RinneSans.woff2", set_name(25, "SourceSans3")),
        ("署名以外的记录只含保留字体名、不含上游全名", "RinneSans.woff2", set_name(9, "Source type team")),
        ("Noto 的许可证网址含保留字体名", "NotoSansSC.woff2", set_name(14, "https://example.com/source")),
        ("Noto 的族名含保留字体名 Source", "NotoSansSC.woff2", set_name(1, "Source Sans")),
        ("全名 nameID 4 漂回上游名", "RinneSans.woff2", set_name(4, "Source Sans 3 Regular")),
        ("排版族名 nameID 16 漂回上游名", "RinneMono.woff2", set_name(16, "DM Mono")),
        ("子族名 nameID 17 不是登记的 Regular", "RinneSans.woff2", set_name(17, "Medium")),
        ("唯一标识 nameID 3 残留不带空格的上游名", "RinneMono.woff2", set_name(3, "1.000;CF;DMMono-Medium")),
        ("Noto 的 PostScript 名漂回 Thin", "NotoSansSC.woff2", set_name(6, "NotoSansSC-Thin")),
        ("许可证声明 nameID 13 里出现保留字体名", "RinneSans.woff2", set_name(13, "Licensed under the OFL; Source")),
        ("许可证网址 nameID 14 里出现保留字体名", "RinneSans.woff2", set_name(14, "https://example.com/Source/OFL")),
        ("许可证声明 nameID 13 里出现上游全名", "RinneMono.woff2", set_name(13, "OFL for DM Mono")),
        ("缺许可证声明", "SpaceGrotesk.woff2", drop_name(13)),
        ("Rinne Sans 缺版权行", "RinneSans.woff2", drop_name(0)),
        ("版权行与 REUSE 登记不一致", "NotoSansSC.woff2", set_name(0, "Copyright 1999 Nobody")),
        ("Rinne Sans 的 U+202F 宽度与 check-text-fit.py 不符", "RinneSans.woff2", widen_nnbsp),
    ]
    # 版权与商标记录（nameID 0、7）不参与残留名字复核：它们按 OFL-1.1 第 2 条逐字保留，本来就会写着上游名字与保留字体名。
    # 许可证声明与网址（13、14）也逐字保留，但里面出现这些名字必须判红（上面的坏样例）。
    # 这里以 nameID 7 的商标声明作正例，改动它不应变红
    if mutated("RinneSans.woff2", set_name(7, "Source and Source Sans 3 are trademarks of Adobe.")):
        fails.append("nameID 7 里的商标声明不应触发残留上游族名或保留字体名判据")
    for label, fname, edit in cases:
        if not mutated(fname, edit):
            fails.append("%s：应当变红却没有" % label)
    # 直接喂给生成器，防止仅检查器能发现许可证记录里的保留名。
    generator_bad = 0
    for fname, _, _, naming, _ in ff.OUTPUTS:
        if not RESERVED.get(fname):
            continue
        for nid in (13, 14):
            with TTFont(os.path.join(fonts_dir, fname)) as font:
                set_name(nid, "Source")(font)
                try:
                    ff.rename_font(font, *naming)
                except SystemExit as err:
                    if "保留字体名" in str(err):
                        generator_bad += 1
                        continue
                fails.append("%s：生成器应拒绝 nameID %d 含保留字体名" % (fname, nid))
    # 命名实例的名字带着上游名时，清理会删掉它；生成器要拒绝产出，不能留下悬空引用
    with TTFont(os.path.join(fonts_dir, "RinneSans.woff2")) as font:
        set_name(font["fvar"].instances[0].subfamilyNameID, "SourceSans3-Regular")(font)
        naming = next(o[3] for o in ff.OUTPUTS if o[0] == "RinneSans.woff2")
        try:
            ff.rename_font(font, *naming)
        except SystemExit as err:
            if "仍被引用" in str(err):
                generator_bad += 1
            else:
                fails.append("生成器拒绝悬空 name 引用的原因不对：%s" % err)
        else:
            fails.append("生成器应拒绝删掉仍被命名实例引用的 name 记录")
    partial = {k: v for k, v in reuse.items() if k != "web/fonts/RinneSans.woff2"}
    if not find_problems(fonts_dir, partial):
        fails.append("REUSE.toml 少登记一个字体文件：应当变红却没有")
    if not find_problems(fonts_dir, reuse, reserved={k: v for k, v in RESERVED.items() if k != "RinneSans.woff2"}):
        fails.append("RESERVED 漏登记 fetch_fonts.OUTPUTS 的一个文件：应当变红却没有")
    if not find_problems(fonts_dir, reuse, {"sans": 0.2, "grotesk": 0.185}):
        fails.append("经 find_problems 入口：U+202F 宽度与字体不符时应当变红却没有")
    if not nnbsp_problems(fonts_dir, {"sans": 0.2, "grotesk": 0.185}):
        fails.append("U+202F 宽度与字体不符时应当变红却没有")
    if nnbsp_problems(fonts_dir, load_text_fit().NNBSP_EM):
        fails.append("check-text-fit.py 里的 U+202F 宽度应当与字体一致")
    # 可变字体逐档核：只有 600 那一档对不上时也要变红（量的是三档，不是只量默认实例）
    with TTFont(os.path.join(fonts_dir, "RinneSans.woff2")) as font:
        weights = [w for w, _adv in (nnbsp_advances(font) or [])]
    if weights != list(SANS_WEIGHTS):
        fails.append("Rinne Sans 的 U+202F 应按 %s 三档量，实际 %s" % (list(SANS_WEIGHTS), weights))
    if fails:
        for f in fails:
            print("[FAIL] 自测：" + f)
        return 1
    print("[PASS] check-font-names 自测通过（坏样例 %d、正例 2）" % (len(cases) + len(axis_cases) + len(ref_cases) + 4 + generator_bad))
    return 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    problems = find_problems(os.path.join(ROOT, "web", "fonts"), reuse_copyrights())
    if problems:
        print("[FAIL] 字体名称门禁 %d 项：" % len(problems))
        for p in problems:
            print("   " + p)
        return 1
    print("[PASS] %d 个字体文件的名称、署名与 REUSE 登记全部符合要求" % len(RESERVED))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
