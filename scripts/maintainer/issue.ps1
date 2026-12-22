#!/usr/bin/env pwsh
# SPDX-License-Identifier: GPL-3.0-or-later
#
# 开 issue，给 issue 或 PR 加减标签。默认只读演练：原样打印会发出的每一个请求，并给出这次计划的指纹；
# 真写要用同样的参数再加 -Apply -Plan <指纹>。对象在演练之后变过（标题、状态、标签、更新时间），或参数、正文变了，
# 指纹就对不上，拒绝执行。写完回读核对。没有关闭、删除、改正文的功能。
#   pwsh scripts/maintainer/issue.ps1 -Open -Title "<标题>" -BodyFile <f> -Labels <a,b,…> [-Role impl] [-Apply -Plan <指纹>]
#   pwsh scripts/maintainer/issue.ps1 -Label -Number <n> [-Add <a,b,…>] [-Remove <a,b,…>] [-Apply -Plan <指纹>]
#   pwsh scripts/maintainer/issue.ps1 -SelfTest
# 标签判据（对改完之后的整组标签）：
#   - 只认 .github/labels.json 里的名字（分大小写），而且 GitHub 上已经有：接口遇到没有的标签会自己建出来；
#   - 恰好一个 type/、恰好一个 prio/，status/ 至多一个。唯一例外：建议 P0 时不打 prio/，改打 status/needs-decision，
#     并且写明 P0：开 issue 时写在正文里，改标签时正文或评论里要已经写了；
#   - prio/P0、flag/release-blocker、type/security 既不能加也不能减，由维护者定；status/needs-triage 不能加，只由模板打。
# 加减各走单独的接口，不整组覆盖，别人同时加的标签不会被抹掉。标题与正文过公开文本检查，正文首行加 agent 隐藏标记。

[CmdletBinding()]
param(
    [switch]$SelfTest, [switch]$Open, [switch]$Label, [string]$Title, [string]$BodyFile, [string[]]$Labels = @(),
    [int]$Number, [string[]]$Add = @(), [string[]]$Remove = @(), [string]$Role = 'impl', [switch]$Apply, [string]$Plan
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'lib/RinneGh.psm1') -Force

$MaintainerOnly = 'prio/P0', 'flag/release-blocker', 'type/security'
$Decision = 'status/needs-decision'

# ---- 标签判据 -------------------------------------------------------------------------------

<# -File 方式调用时「a,b」是一个字符串：按逗号拆开，去掉空白；重复的报错。按序数排序，指纹才稳定。 #>
function Split-LabelList {
    param([AllowEmptyCollection()][string[]]$Value = @())
    $list = [string[]]@($Value | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    [array]::Sort($list, [StringComparer]::Ordinal)
    for ($i = 1; $i -lt $list.Count; $i++) { if ($list[$i] -ceq $list[$i - 1]) { throw "标签写了两遍：$($list[$i])" } }
    , $list
}

function Get-Vocabulary {
    $path = Join-Path (Get-RinneRepoRoot) '.github/labels.json'
    , [string[]]@((Get-Content -Raw -LiteralPath $path | ConvertFrom-Json).labels | ForEach-Object { $_.name })
}

<# 要加或要减的名字本身：在词表里、不是维护者专用的。 #>
function Assert-LabelNames {
    param([string[]]$Adding = @(), [string[]]$Removing = @(), [string[]]$Vocabulary)
    foreach ($l in @($Adding) + @($Removing)) {
        if ($MaintainerOnly -ccontains $l) {
            throw "$l 只由维护者加减。要建议时加 $Decision 并在正文写明；建议 P0 时先不打 prio/，建议 type/security 时先打最接近的其他 type/"
        }
    }
    foreach ($l in $Adding) {
        if ($Vocabulary -cnotcontains $l) { throw "标签不在 .github/labels.json 里：$l" }
        if ($l -ceq 'status/needs-triage') { throw 'status/needs-triage 只由 issue 模板打' }
    }
    # 减的名字不要求在词表里：换名之前留下的旧标签要能摘掉
    foreach ($l in $Adding) { if ($Removing -ccontains $l) { throw "同一个标签又加又减：$l" } }
}

<# 改完之后的整组标签。 #>
function Assert-LabelSet {
    param([string[]]$Set = @())
    $of = { param($prefix) @($Set | Where-Object { $_.StartsWith($prefix, [StringComparison]::Ordinal) }) }
    $type = @(& $of 'type/'); $prio = @(& $of 'prio/'); $status = @(& $of 'status/')
    if ($type.Count -ne 1) { throw "改完要恰好一个 type/，现在是 $($type.Count) 个：$($type -join '、')" }
    if ($status.Count -gt 1) { throw "改完 status/ 至多一个，现在是 $($status.Count) 个：$($status -join '、')" }
    if ($prio.Count -gt 1) { throw "改完要恰好一个 prio/，现在是 $($prio.Count) 个：$($prio -join '、')" }
    if (-not $prio.Count -and $Set -cnotcontains $Decision) {
        throw "改完要恰好一个 prio/，现在一个也没有（只有建议 P0 并打了 $Decision 时可以不打）"
    }
}

function Assert-LiveLabels {
    param([string[]]$Names = @())
    if (-not $Names.Count) { return }
    $live = @(Get-RinneApi "repos/$(Get-RinneRepo)/labels?per_page=100" -Paginate | ForEach-Object { $_.name })
    foreach ($l in $Names) { if ($live -cnotcontains $l) { throw "GitHub 上还没有标签 $l：先由维护者同步标签" } }
}

function Test-SaysP0 { param([AllowEmptyString()][AllowNull()][string]$Text) $Text -cmatch '(?<![A-Za-z0-9])P0(?![A-Za-z0-9])' }

# ---- 计划 -----------------------------------------------------------------------------------

<# Requests 是会发出的全部请求，Seen 是演练时看到的对象状态；两者一起算指纹。 #>
function New-Plan {
    param([string]$Summary, [object[]]$Requests, $Seen)
    $text = ConvertTo-RinneJsonText @([ordered]@{ requests = @($Requests); seen = $Seen })
    $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($text))).ToLowerInvariant()
    [pscustomobject]@{ Summary = $Summary; Requests = @($Requests); Id = $hash.Substring(0, 16) }
}

function Get-OpenPlan {
    param([string]$Title, [string]$Body, [string[]]$Labels, [string]$Role)
    if (-not $Title.Trim() -or $Title -match '[\r\n]' -or $Title -cne $Title.Trim() -or $Title.Length -gt 256) {
        throw '标题要非空、单行、首尾没有空白、不超过 256 字符'
    }
    if (-not $Body.Trim()) { throw '正文不能为空' }
    $names = Split-LabelList $Labels
    Assert-LabelNames -Adding $names -Vocabulary (Get-Vocabulary)
    Assert-LabelSet $names
    if (-not @($names -clike 'prio/*').Count -and -not (Test-SaysP0 $Body)) { throw '没打 prio/ 就是建议 P0：正文要写明建议 P0 与理由' }
    Assert-PublicText $Title 'issue 标题'
    $head = (Invoke-RinneGit @('rev-parse', 'HEAD')).Out.Trim()
    $full = Format-AgentText -Text ($Body -replace "`r`n", "`n") -Role $Role -Kind 'issue' -Round 0 -Head $head -Label 'issue 正文'
    Assert-LiveLabels $names
    $repo = Get-RinneRepo
    # 上一次其实建成了、只是没收到回应时，重试不能再开一个
    $same = @(Get-RinneApi "repos/$repo/issues?state=open&per_page=100" -Paginate | Where-Object { $_.title -ceq $Title })
    if ($same.Count) { throw "已有同标题的打开项 #$($same[0].number)，不重开" }
    $payload = [ordered]@{ title = $Title; body = $full; labels = $names }
    New-Plan -Summary '开一个 issue' -Seen $null -Requests @([ordered]@{ method = 'POST'; path = "repos/$repo/issues"; body = $payload })
}

function Get-ItemState {
    param([int]$Number)
    $i = Get-RinneApi "repos/$(Get-RinneRepo)/issues/$Number"
    if ([int]$i.number -ne $Number) { throw "读到的是 #$($i.number)，不是 #$Number（可能已被转移）" }
    [ordered]@{
        number = $Number; kind = $(if (Get-RinneProp $i 'pull_request') { 'PR' } else { 'issue' }); title = [string]$i.title
        state = [string]$i.state; updated = [string]$i.updated_at; labels = (Split-LabelList @($i.labels | ForEach-Object { $_.name }))
    }
}

<# 返回计划，另带改完之后应有的整组标签（Want），回读时用。 #>
function Get-LabelPlan {
    param([int]$Number, [string[]]$Add = @(), [string[]]$Remove = @())
    if ($Number -le 0) { throw '-Number 要是正整数' }
    $adding = Split-LabelList $Add; $removing = Split-LabelList $Remove
    if (-not $adding.Count -and -not $removing.Count) { throw '至少给一个 -Add 或 -Remove' }
    Assert-LabelNames -Adding $adding -Removing $removing -Vocabulary (Get-Vocabulary)
    $item = Get-ItemState $Number
    foreach ($l in $adding) { if ($item.labels -ccontains $l) { throw "#$Number 已经有 $l" } }
    foreach ($l in $removing) { if ($item.labels -cnotcontains $l) { throw "#$Number 没有 $l，不用摘" } }
    $want = Split-LabelList (@($item.labels | Where-Object { $removing -cnotcontains $_ }) + $adding)
    Assert-LabelSet $want
    if (-not @($want -clike 'prio/*').Count) {
        $base = "repos/$(Get-RinneRepo)/issues/$Number"
        $texts = @((Get-RinneApi $base).body) + @(Get-RinneApi "$base/comments?per_page=100" -Paginate | ForEach-Object { $_.body })
        if (-not @($texts | Where-Object { Test-SaysP0 $_ }).Count) { throw "改完没有 prio/ 就是建议 P0：先在 #$Number 的正文或评论里写明建议 P0 与理由" }
    }
    Assert-LiveLabels $adding
    $path = "repos/$(Get-RinneRepo)/issues/$Number/labels"
    $requests = @(
        if ($adding.Count) { [ordered]@{ method = 'POST'; path = $path; body = [ordered]@{ labels = $adding } } }
        foreach ($l in $removing) { [ordered]@{ method = 'DELETE'; path = "$path/$([uri]::EscapeDataString($l))"; body = $null } }
    )
    $sum = "$($item.kind) #$Number（$($item.state)）$($item.title)`n  现在：$($item.labels -join '、')`n  改完：$($want -join '、')"
    $p = New-Plan -Summary $sum -Requests $requests -Seen $item
    $p | Add-Member -NotePropertyName Want -NotePropertyValue $want
    $p
}

function Format-Plan {
    param($P)
    $lines = @($P.Summary, '会发出的请求：')
    foreach ($r in $P.Requests) {
        $lines += "  $($r.method) $($r.path)"
        if ($null -eq $r.body) { continue }
        foreach ($k in $r.body.Keys) {
            $v = $r.body[$k]
            if ($v -is [string] -and $v.Contains("`n")) { $lines += "    ${k}："; $lines += @($v -split "`n" | ForEach-Object { "      $_" }) }
            else { $lines += "    ${k}：$(@($v) -join '、')" }
        }
    }
    $lines + "计划指纹：$($P.Id)"
}

# ---- 执行 -----------------------------------------------------------------------------------

function Assert-PlanId {
    param($P, [string]$Id)
    if (-not $Id) { throw '-Apply 要带 -Plan <指纹>：先不带 -Apply 演练一遍，看过再执行' }
    if ($P.Id -cne $Id) { throw '计划指纹对不上：演练之后对象、参数或正文变了，什么都没写；重新演练' }
}

function Send-Request {
    param($Request)
    if ($null -ne $Request.body) { return Invoke-RinneApiWrite -Method $Request.method -Path $Request.path -Body ([hashtable]$Request.body) }
    Invoke-RinneGh @('api', '-X', $Request.method, $Request.path) | Out-Null
}

function Invoke-OpenIssue {
    param([string]$Title, [string]$Body, [string[]]$Labels, [string]$Role, [bool]$Apply, [string]$Plan)
    $p = Get-OpenPlan -Title $Title -Body $Body -Labels $Labels -Role $Role
    if (-not $Apply) { return (Format-Plan $p) + '演练：什么都没写' }
    Assert-PlanId $p $Plan
    $made = Send-Request $p.Requests[0]
    $n = [int]$made.number
    $i = try { Get-RinneApi "repos/$(Get-RinneRepo)/issues/$n" } catch { throw "issue #$n 已经建好，但回读失败：$($_.Exception.Message)。不要重开，去核对它" }
    $sent = $p.Requests[0].body
    $diff = @(
        if ($i.title -cne $sent.title) { '标题' }
        if (([string]$i.body -replace "`r`n", "`n").TrimEnd() -cne $sent.body.TrimEnd()) { '正文' }
        if (((Split-LabelList @($i.labels | ForEach-Object { $_.name })) -join ',') -cne ($sent.labels -join ',')) { '标签' }
    )
    if ($diff.Count) { throw "issue #$n 已经建好，但回读与发出的不一致：$($diff -join '、')。不要重开，去核对 $($i.html_url)" }
    "已开 issue #$n，回读一致：$($i.html_url)"
}

function Invoke-LabelChange {
    param([int]$Number, [string[]]$Add = @(), [string[]]$Remove = @(), [bool]$Apply, [string]$Plan)
    $p = Get-LabelPlan -Number $Number -Add $Add -Remove $Remove
    if (-not $Apply) { return (Format-Plan $p) + '演练：什么都没写' }
    Assert-PlanId $p $Plan
    $failure = $null
    try { foreach ($r in $p.Requests) { Send-Request $r | Out-Null } } catch { $failure = $_.Exception.Message }
    $now = try { (Get-ItemState $Number).labels -join '、' } catch {
        throw "#$Number $($failure ? "写到一半失败：$failure" : '写请求都已发出')，回读也失败：$($_.Exception.Message)。去核对此刻的标签"
    }
    if ($failure) { throw "#$Number 写到一半失败：$failure。回读到的标签：$now" }
    if ($now -cne ($p.Want -join '、')) { throw "#$Number 回读与计划不一致。应为：$($p.Want -join '、')；回读：$now" }
    "已改 #$Number 的标签，回读一致：$now"
}

# ---- 自测 -----------------------------------------------------------------------------------

function Invoke-SelfTest {
    $cases = New-RinneCases
    $needles = Enter-RinneSelfTestNeedles
    $oldToken = $env:GH_TOKEN
    $log = [System.Collections.Generic.List[string]]::new()
    $names = 'type/bug', 'type/chore', 'type/security', 'prio/P0', 'prio/P2', 'prio/P3', 'status/needs-triage', 'status/needs-decision',
        'status/blocked', 'source/review', 'area/ci', 'flag/release-blocker', 'good first issue'
    # 词表用固定的一份，自测不随 labels.json 变
    $realVocabulary = ${function:Get-Vocabulary}
    $s = @{ Login = 'DLsnows'; Live = $names; Labels = @('type/chore', 'prio/P3', 'needs/old'); Updated = '2026-01-01T00:00:00Z'; State = 'open'; Title = '示例'
        Others = @(); Made = $null; Tamper = $null; DeleteFails = $false; DropWrites = $false; ReadFailsAfterWrite = $false
        Body = '现象'; Comments = @() }
    $obj = { param($list) , @($list | ForEach-Object { [pscustomobject]@{ name = $_ } }) }
    $routes = [ordered]@{
        '^gh auth token --user DLsnows$' = { 'tok-selftest' }
        '^gh api user --jq \.login$'     = { $s.Login }
        'rev-parse HEAD$'                = { 'a' * 40 }
        '/labels\?per_page=100$'         = { , @(& $obj $s.Live) }
        'issues\?state=open'             = { , @($s.Others) }
        'api -X POST \S+/issues --input' = { param($argv)
            $s.Made = Get-Content -Raw $argv[-1] | ConvertFrom-Json
            @{ number = 41 } }
        'api -X POST \S+/issues/7/labels --input' = { param($argv)
            if (-not $s.DropWrites) { $s.Labels = @($s.Labels) + @((Get-Content -Raw $argv[-1] | ConvertFrom-Json).labels) }
            , @() }
        'api -X DELETE \S+/issues/7/labels/' = { param($argv)
            if ($s.DeleteFails) { return @{ Code = 1; Out = ''; Err = 'HTTP 503' } }
            $gone = [uri]::UnescapeDataString(($argv[-1] -split '/labels/')[1])
            $s.Labels = @($s.Labels | Where-Object { $_ -cne $gone }); '' }
        '/issues/7/comments\?'  = { , @($s.Comments | ForEach-Object { [pscustomobject]@{ body = $_ } }) }
        '/issues/7$'  = {
            if ($s.ReadFailsAfterWrite -and (& $writes)) { return @{ Code = 1; Out = ''; Err = 'HTTP 502' } }
            @{ number = 7; title = $s.Title; body = $s.Body; state = $s.State; updated_at = $s.Updated; labels = @(& $obj $s.Labels) } }
        '/issues/8$'  = { @{ number = 9; title = 'x'; state = 'open'; updated_at = 'x'; labels = @() } }
        '/issues/41$' = {
            if ($s.ReadFailsAfterWrite) { return @{ Code = 1; Out = ''; Err = 'HTTP 502' } }
            $v = @{ number = 41; title = $s.Made.title; body = ($s.Made.body -replace "`n", "`r`n"); html_url = 'https://github.com/x/y/issues/41'; labels = @(& $obj $s.Made.labels) }
            if ($s.Tamper) { & $s.Tamper $v }
            $v }
    }
    $writes = { @($log | Where-Object { $_ -match ' -X ' }).Count }
    $reset = { $s.Labels = @('type/chore', 'prio/P3', 'needs/old'); $s.Updated = '2026-01-01T00:00:00Z'; $s.State = 'open'; $s.Title = '示例'; $log.Clear() }
    $id = { param($out) ([regex]::Match(($out -join "`n"), '计划指纹：([0-9a-f]{16})')).Groups[1].Value }
    # 拒绝：抛错、原因对得上，而且一个写请求也没发
    $refuse = { param([string]$label, [string]$why, [scriptblock]$sb)
        $log.Clear(); $msg = ''
        try { & $sb | Out-Null } catch { $msg = $_.Exception.Message }
        Add-RinneCase $cases $label $true ($msg -match $why -and (& $writes) -eq 0) }
    $said = { param([scriptblock]$sb) try { & $sb | Out-Null; '' } catch { $_.Exception.Message } }
    $lab = { param($add, $remove = @(), $apply = $false, $plan = '') Invoke-LabelChange -Number 7 -Add $add -Remove $remove -Apply $apply -Plan $plan }
    $new = { param($labels, $title = '示例缺陷', $body = "现象`n步骤", $apply = $false, $plan = '')
        Invoke-OpenIssue -Title $title -Body $body -Labels $labels -Role impl -Apply $apply -Plan $plan }
    try {
        Set-Item function:script:Get-Vocabulary { , [string[]]$names }.GetNewClosure()
        Set-RinneFake (New-RinneFake -Routes $routes -Log $log)

        # 身份
        Initialize-RinneIdentity
        Add-RinneCase $cases '身份是维护者' $false ($env:GH_TOKEN -ne 'tok-selftest')
        $s.Login = 'someone-else'
        Add-RinneCase $cases '身份不是维护者' $true (Test-Throws { Initialize-RinneIdentity })
        $s.Login = 'DLsnows'

        # 加减标签：演练
        $log.Clear()
        $dry = & $lab @('source/review,area/ci') @('needs/old')
        $text = $dry -join "`n"
        Add-RinneCase $cases '演练：不写，原样列出每个请求与改完的整组' $false (-not ((& $writes) -eq 0 -and
                $text -match 'POST repos/synchain-oss/rinne/issues/7/labels\n    labels：area/ci、source/review\n  DELETE repos/synchain-oss/rinne/issues/7/labels/needs%2Fold\n' -and
                $text -match '改完：area/ci、prio/P3、source/review、type/chore' -and (& $id $dry)))
        Add-RinneCase $cases '同样的状态与参数，指纹不变' $false ((& $id (& $lab @('area/ci', 'source/review') @('needs/old'))) -ne (& $id $dry))
        # 执行：指纹对得上才写，写完回读
        $done = & $lab @('source/review', 'area/ci') @('needs/old') $true (& $id $dry)
        Add-RinneCase $cases '执行：恰好发出演练列出的两个请求，回读一致' $false (-not ($done -match '回读一致' -and (& $writes) -eq 2 -and ($s.Labels -join ',') -ceq 'type/chore,prio/P3,area/ci,source/review'))
        & $reset
        $good = & $id (& $lab @('area/ci'))
        & $refuse '-Apply 不带指纹' '要带 -Plan' { & $lab @('area/ci') @() $true }
        Add-RinneCase $cases '指纹对不上时不给出新指纹' $false ((& $said { & $lab @('source/review') @() $true $good }) -match '[0-9a-f]{16}')
        & $refuse '参数与演练不同' '指纹对不上' { & $lab @('source/review') @() $true $good }
        foreach ($c in @(
                @{ Label = '更新时间变了'; Set = { $s.Updated = '2026-01-01T00:00:01Z' } }, @{ Label = '标签变了'; Set = { $s.Labels += 'source/review' } },
                @{ Label = '被关闭了'; Set = { $s.State = 'closed' } }, @{ Label = '标题变了'; Set = { $s.Title = '换了' } })) {
            & $reset; & $c.Set
            & $refuse "演练之后对象变过：$($c.Label)" '指纹对不上' { & $lab @('area/ci') @() $true $good }
        }
        & $reset
        $s.DropWrites = $true
        Add-RinneCase $cases '写了没生效，回读要报出来' $true ((& $said { & $lab @('area/ci') @() $true $good }) -match '回读与计划不一致')
        $s.DropWrites = $false; & $reset
        $two = & $id (& $lab @('area/ci') @('needs/old'))
        $s.DeleteFails = $true
        Add-RinneCase $cases '写到一半失败，报出原因与此刻的标签' $true ((& $said { & $lab @('area/ci') @('needs/old') $true $two }) -match '写到一半失败.*503.*area/ci')
        & $reset; $s.ReadFailsAfterWrite = $true
        Add-RinneCase $cases '写到一半失败，回读也失败：两个原因都报出来' $true ((& $said { & $lab @('area/ci') @('needs/old') $true $two }) -match '写到一半失败.*503.*回读也失败.*502')
        $s.DeleteFails = $false; & $reset
        Add-RinneCase $cases '写完但回读失败：说明写请求都已发出' $true ((& $said { & $lab @('area/ci') @('needs/old') $true $two }) -match '写请求都已发出，回读也失败.*502')
        $s.ReadFailsAfterWrite = $false; & $reset

        # 名字
        & $refuse '不在词表里' '不在 .github/labels.json' { & $lab @('area/none') }
        & $refuse '只差大小写' '不在 .github/labels.json' { & $lab @('Area/CI') }
        & $refuse '加 needs-triage' '只由 issue 模板打' { & $lab @('status/needs-triage') }
        & $refuse '同一个标签又加又减' '又加又减' { & $lab @('area/ci') @('area/ci') }
        & $refuse '写了两遍' '写了两遍' { & $lab @('area/ci', 'area/ci') }
        & $refuse '什么都没给' '至少给一个' { & $lab @() }
        & $refuse '编号不是正整数' '要是正整数' { Invoke-LabelChange -Number 0 -Add 'area/ci' -Apply $false }
        & $refuse '已经有的再加' '已经有' { & $lab @('prio/P3') }
        & $refuse '没有的再摘' '没有 area/ci' { & $lab @() @('area/ci') }
        & $refuse '读到的编号不是要改的' '可能已被转移' { Invoke-LabelChange -Number 8 -Add 'area/ci' -Apply $false }
        $s.Live = @($names | Where-Object { $_ -ne 'area/ci' })
        & $refuse 'GitHub 上还没有这个标签' '还没有标签 area/ci' { & $lab @('area/ci') }
        $s.Live = $names
        foreach ($p in $MaintainerOnly) {
            & $refuse "加 $p" '只由维护者加减' { & $lab @($p) }
            $s.Labels = @('type/chore', 'prio/P3', $p)
            & $refuse "摘 $p" '只由维护者加减' { & $lab @() @($p) }
            & $refuse "开 issue 时打 $p" '只由维护者加减' { & $new @('type/bug', 'prio/P2', $p) }
            & $reset
        }

        # 改完的整组
        & $refuse '两个 type/' '恰好一个 type/' { & $lab @('type/bug') }
        & $refuse '没有 type/' '恰好一个 type/' { & $lab @() @('type/chore') }
        & $refuse '两个 prio/' '恰好一个 prio/' { & $lab @('prio/P2') }
        & $refuse '没有 prio/' '一个也没有' { & $lab @() @('prio/P3') }
        $s.Labels += 'status/blocked'
        & $refuse '两个 status/' 'status/ 至多一个' { & $lab @('status/needs-decision') }
        & $reset
        Add-RinneCase $cases '换 type/ 与 prio/' $false (Test-Throws { & $lab @('type/bug', 'prio/P2') @('type/chore', 'prio/P3') })
        & $refuse '摘掉 prio/ 而正文与评论都没提 P0' '正文或评论里写明建议 P0' { & $lab @('status/needs-decision') @('prio/P3') }
        $s.Body = '建议 P0：启动即崩溃'
        Add-RinneCase $cases '建议 P0（写在正文里）：摘掉 prio/，加 needs-decision' $false (Test-Throws { & $lab @('status/needs-decision') @('prio/P3') })
        $s.Body = $null; $s.Comments = @('先看看', '建议 P0：启动即崩溃')
        Add-RinneCase $cases '建议 P0（写在评论里，正文为空）：摘掉 prio/，加 needs-decision' $false (Test-Throws { & $lab @('status/needs-decision') @('prio/P3') })
        $s.Body = '现象'; $s.Comments = @()
        $s.Labels = @('type/security', 'prio/P0')
        Add-RinneCase $cases '维护者打过的原样留着，别的照常加' $false (Test-Throws { & $lab @('area/ci') })
        & $reset

        # 开 issue
        $log.Clear()
        $dry = & $new @('type/bug,prio/P2', 'good first issue')
        $text = $dry -join "`n"
        Add-RinneCase $cases '开 issue 演练：不写，列出标题、带标记的正文与标签' $false (-not ((& $writes) -eq 0 -and $text -match 'title：示例缺陷' -and
                $text -match '<!-- rinne-agent v1 role=impl kind=issue round=0 head=aaaaaaa -->\n      现象\n      步骤' -and $text -match 'labels：good first issue、prio/P2、type/bug'))
        $plan = & $id $dry
        $done = & $new @('type/bug', 'prio/P2', 'good first issue') '示例缺陷' "现象`r`n步骤`r`n" $true $plan
        Add-RinneCase $cases '开 issue 执行：只发一个请求，回读一致' $false (-not ($done -match '已开 issue #41，回读一致' -and (& $writes) -eq 1 -and $s.Made.title -ceq '示例缺陷'))
        foreach ($c in @(@{ F = '标题'; Set = { param($v) $v.title = 'x' } }, @{ F = '正文'; Set = { param($v) $v.body = 'x' } }, @{ F = '标签'; Set = { param($v) $v.labels = @() } })) {
            $s.Tamper = $c.Set
            Add-RinneCase $cases "开好之后回读的$($c.F)不一致" $true ((& $said { & $new @('type/bug', 'prio/P2', 'good first issue') '示例缺陷' "现象`n步骤" $true $plan }) -match "已经建好.*不一致：$($c.F)。")
        }
        $s.Tamper = $null; $s.ReadFailsAfterWrite = $true
        Add-RinneCase $cases '开好之后回读失败：报出编号，不让重开' $true ((& $said { & $new @('type/bug', 'prio/P2', 'good first issue') '示例缺陷' "现象`n步骤" $true $plan }) -match '#41 已经建好，但回读失败.*502.*不要重开')
        $s.ReadFailsAfterWrite = $false
        $ok = 'type/bug', 'prio/P2'
        & $refuse '开 issue：-Apply 不带指纹' '要带 -Plan' { & $new $ok '示例缺陷' "现象`n步骤" $true }
        & $refuse '开 issue：正文与演练时不同' '指纹对不上' { & $new @('type/bug', 'prio/P2', 'good first issue') '示例缺陷' '换了' $true $plan }
        & $refuse '开 issue：标签不全' '一个也没有' { & $new @('type/bug') }
        & $refuse '开 issue：不打 prio/ 而正文没提 P0' '正文要写明建议 P0' { & $new @('type/bug', 'status/needs-decision') }
        Add-RinneCase $cases '开 issue：建议 P0 并写明' $false (Test-Throws { & $new @('type/bug', 'status/needs-decision') '示例缺陷' '建议 P0：启动即崩溃' })
        Add-RinneCase $cases '开 issue：P0 紧贴汉字也算写明' $false (Test-Throws { & $new @('type/bug', 'status/needs-decision') '示例缺陷' '建议P0级：启动即崩溃' })
        & $refuse '开 issue：别的词里带 P0 不算写明' '正文要写明建议 P0' { & $new @('type/bug', 'status/needs-decision') '示例缺陷' 'HTTP0 与 P01' }
        & $refuse '开 issue：标签不在词表里' '不在 .github/labels.json' { & $new @('type/bug', 'prio/P2', 'later') }
        $s.Live = @('type/bug')
        & $refuse '开 issue：GitHub 上还没有标签' '还没有标签 prio/P2' { & $new $ok }
        $s.Live = $names
        foreach ($t in '', ' 前有空白', "两`n行", ('长' * 257)) { & $refuse "开 issue：标题不合格（$($t.Length) 字符）" '标题要非空' { & $new $ok $t } }
        & $refuse '开 issue：正文为空' '正文不能为空' { & $new $ok '示例缺陷' " `n" }
        $local = 'C:' + '\Users\someone'
        & $refuse '开 issue：标题含本机路径' 'issue 标题 没过' { & $new $ok "在 $local 下出错" }
        & $refuse '开 issue：正文含本机路径' 'issue 正文 没过' { & $new $ok '示例缺陷' "日志在 $local" }
        & $refuse '开 issue：正文含个人针' 'issue 正文 没过' { & $new $ok '示例缺陷' 'rinne-selftest-fake-needle-7c1e' }
        & $refuse '开 issue：正文自己写了隐藏标记' '不要自己写' { & $new $ok '示例缺陷' '<!-- rinne-agent x -->' }
        $s.Others = @([pscustomobject]@{ number = 5; title = '示例缺陷' })
        & $refuse '开 issue：已有同标题的打开项' '#5，不重开' { & $new $ok }
        $s.Others = @()

        Set-Item function:script:Get-Vocabulary $realVocabulary
        $vocab = Get-Vocabulary
        Add-RinneCase $cases '词表读自 .github/labels.json' $false (-not ($vocab.Count -gt 1 -and $vocab -ccontains 'good first issue'))
    } finally {
        Set-Item function:script:Get-Vocabulary $realVocabulary
        Set-RinneFake $null
        Exit-RinneSelfTestNeedles $needles
        $env:GH_TOKEN = $oldToken
    }
    Complete-RinneSelfTest $cases 'issue'
}

if ($SelfTest) { exit (Invoke-SelfTest) }
if ($Open.IsPresent -eq $Label.IsPresent) { throw '-Open 与 -Label 恰好给一个' }
if ($Plan -and -not $Apply) { throw '-Plan 只和 -Apply 一起用' }
if ($Open) {
    if ($Number -or $Add.Count -or $Remove.Count) { throw '-Open 不用 -Number、-Add、-Remove；标签写在 -Labels' }
    if (-not $BodyFile) { throw '-Open 需要 -Title、-BodyFile 与 -Labels' }
    $body = [IO.File]::ReadAllText((Resolve-Path -LiteralPath $BodyFile).ProviderPath, [Text.UTF8Encoding]::new($false))
    Initialize-RinneIdentity
    Write-Output (Invoke-OpenIssue -Title $Title -Body $body -Labels $Labels -Role $Role -Apply $Apply.IsPresent -Plan $Plan)
} else {
    if ($Title -or $BodyFile -or $Labels.Count) { throw '-Label 只用 -Number、-Add、-Remove；不改标题与正文' }
    Initialize-RinneIdentity
    Write-Output (Invoke-LabelChange -Number $Number -Add $Add -Remove $Remove -Apply $Apply.IsPresent -Plan $Plan)
}
