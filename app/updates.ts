type UpdateCopy = { title: string; summary: string; details: string[] };
export type UpdateNote = UpdateCopy & { date: string; en?: UpdateCopy };

/** タイトル画面は最新1件だけ表示し、全件は更新履歴画面で読む。 */
export const UPDATE_NOTES: UpdateNote[] = [
  {date:"2026.12.02",title:"0.2 Beta 9｜熟練技",summary:"熟練度12で標準技の入れ替えを解放。騎士は10階の階層主を倒すと解放。",details:[
    "全8職業が、標準技1つと交換できる熟練技を出発前に選べる",
    "基本能力と技の数は変わらない。効果と消費MPを見比べて選ぶ",
    "以前の騎士解放とセーブはそのまま。これからは地下10階の階層主撃破で解放",
  ],en:{title:"0.2 Beta 9 · Mastery Techniques",summary:"Mastery 12 unlocks a skill swap. Defeat the Floor 10 boss to unlock Knight.",details:[
    "All eight classes can replace one standard skill with an alternate before setting out.",
    "Compare effects and MP costs; base stats and skill slots stay unchanged.",
    "Previous Knight unlocks and saves are kept. New unlocks require defeating the Floor 10 boss.",
  ]}},
  {date:"2026.12.02",title:"0.2 Beta 8｜宝箱か、階段か",summary:"最初の3階に分かれ道。遠くへのタップ移動は魔物の手前で止まる。",details:[
    "番人の宝箱を取りに行くか、戦わず階段への道を進むかを選べる",
    "地図の危険な床には「!」を表示。近くの床や十字キーで一歩ずつ進める",
    "全職業の技を戦闘の主操作の隣に移し、効果と消費MPを表示",
  ],en:{title:"0.2 Beta 8 · Chests or Stairs",summary:"Choose a path in the first three floors. Long taps stop before visible danger.",details:[
    "Explore a guarded chest or find an alternate path to the stairs.",
    "An exclamation mark highlights combat risk. Step deliberately with the pad or an adjacent tap.",
    "Every class's skills show their cost and effect next to the main battle actions.",
  ]}},
  {date:"2026.12.02",title:"0.2 Beta 7｜地下の音",summary:"場面ごとの曲と、保存した冒険からの音の再開を改善。",details:[
    "探索、通常戦闘、階層主、商店、奈落降下、踏破の曲を切り替える",
    "選んだ音量で続きから再開。音設定で効果音を試せる",
    "試遊版からランキングやアクセス集計へは送信しない",
  ],en:{title:"0.2 Beta 7 · Sounds of the Depths",summary:"Distinct scene music and sound that resumes with your adventure.",details:[
    "Different music for exploration, regular battles, bosses, shops, Abyss Descent, and victory.",
    "Continue at your saved volume settings and try effects in the sound menu.",
    "Playtest builds do not send rankings or web analytics.",
  ]}},
  {date:"2026.12.02",title:"0.2 Beta 6｜道具袋と再挑戦",summary:"戦闘の手元で道具を確認。安全地点への再挑戦も選びやすく。",details:[
    "道具袋を戦闘の主操作のすぐ下に移し、効果と敵の手番後のHPを予測",
    "止血布は出血がなくても小回復に使える。回復薬の上限と店の在庫は変更なし",
    "結果画面から1階に戻る、職業・依頼を選び直す、安全地点の奈落降下を選べる",
  ],en:{title:"0.2 Beta 6 · Pocket Tools and Retry",summary:"See what each item can do before using it, and choose how to try again.",details:[
    "Open the item pouch below the main battle actions and preview the next turn.",
    "Bandages can heal a little without bleeding. Potion limits and stock are unchanged.",
    "Retry from Floor 1, change class or request, or choose an unlocked Abyss Descent landing.",
  ]}},
  {date:"2026.12.02",title:"0.2 Beta 5｜回復の一手",summary:"薬を使う前に、被弾後のHPが分かります。魔法使いの読み合いも刷新。",details:[
    "薬の回復量、敵の一手の後に残るHP、回復しても危険な状況を表示",
    "火球は再生を止め、氷結は通常攻撃を止める。強攻撃を防いでMP1回復",
    "スマホ幅では戦闘をスクロールしてもHPとMPを表示",
    "職業の熟練度8で、出発時に剣または旅装を1点借りられる",
  ],en:{title:"0.2 Beta 5 · A Moment to Heal",summary:"See your HP after the next hit before spending a Potion. Mage spells have sharper roles.",details:[
    "Preview healing, remaining HP, and lethal hits before using a Potion.",
    "Fireball stops regeneration; Icebind stops normal hits. Guarding heavy hits restores 1 MP.",
    "HP and MP stay visible while scrolling in mobile combat.",
    "Mastery 8 unlocks a loaned sword or coat at the start of a normal run.",
  ]}},
  { date:"2026.12.02", title:"0.2 Beta 4｜武器と魔物の相性", summary:"斬撃・打撃・刺突、土地ごとの魔物と武器、階層主の図鑑を追加。", details:[
    "武器の攻撃タイプで敵の弱点や耐性を突ける",
    "10階帯ごとに代表の魔物と店の名物武器が変わる",
    "魔物100体の記録を維持し、階層主10体を別ページに追加",
    "弱点・耐性・反射・吸収を英語の戦闘結果にも表示",
  ], en:{title:"0.2 Beta 4 · Weapons and Weaknesses",summary:"Match slash, impact, or pierce to the foes of each region.",details:[
    "Weapon families use different attacks against weaknesses and resistances.",
    "Every ten floors bring local monsters and a merchant's specialty weapon.",
    "The archive keeps all 100 monsters and adds a separate page for the ten bosses.",
    "English battle reports show weaknesses, resistances, reflection, and absorption.",
  ]}},
  { date: "2026.12.02", title: "0.2 Beta 3｜砕けた王冠", summary: "地下の目印、盗賊の連撃、100階に新しい勝ち筋と踏破報酬。", details: ["広場、橋、脇廊など、10地域に固有の形をした地形を配置", "盗賊の連撃が守りを崩し、通常攻撃を軽減する", "100階の王冠が砕けると溜めが入り、回復の機会が生まれる", "達成した依頼で熟練度を獲得。専用の外見色と踏破称号を追加", "宝箱の回復薬出現を24%に戻し、最大3個・各店1個は維持"] },
  { date: "2026.12.01", title: "0.2 Beta 2｜敵の一手を読め", summary: "強攻撃は防御で反撃。25種の魔物と10体の階層主が新しい姿に。", details: ["敵が強攻撃する前に、受ける傷と防御反撃の値を表示", "地図と十字キー、戦闘中のHP・MPを維持。案内は操作を隠さない場所へ", "初回3階までの短い導入と、続きから再開できる入口", "10地域の探索曲と、最初・最後の階層主の固有曲。BGMと効果音を個別設定", "深層の敵の攻撃力を調整。回復薬は最大3、各店に1個のまま"] },
  { date: "2026.09.12", title: "奈落を滑り降りろ！", summary: "奈落降下を20秒のスライド回避ゲームへ刷新。本編の記録と宝箱も修正しました。", details: ["指のスライド・キー長押しで滑らかに移動。岩と蝙蝠を避け、金色の補給箱を回収", "被弾後の無敵時間、一時停止、残り時間・着地進行バーを追加", "深層の貸与装備と開始レベルを再調整し、全8職業80,000試行で着地後を検証", "宝箱から武器・防具が出ない不具合、遺物候補の重複、宝箱依頼の進行リセットを修正", "侍・錬金術師のランキング、送信待ちの詰まり、100位外の今回記録表示を修正", "セーブの検査・復旧とオフライン用の初回キャッシュを強化", "テストプレイによる通常記録の更新を停止。許可済みの職業解放のみ維持"] },
  { date: "2026.08.04", title: "奈落へ、もう一つの降下路", summary: "一度倒した階層主の先へ、風喰い傘で再到達できます。", details: ["通常プレイで倒した階層主の次階を安全地点として記録", "岩・蝙蝠・火の粉を避ける約30秒の三レーン降下ゲームを追加", "成功すると一段低い貸与装備と限られた補給で安全地点から再開", "奈落降下ルートの記録は通常の総合ランキングから分離"] },
  { date: "2026.08.01", title: "ホーム画面の地下百景", summary: "iPhone・Androidで追加しやすく、通信が切れても本体を開けるようにしました。", details: ["PWAマニフェストと地下百景のテーマ色を追加", "ホーム画面追加後はアプリのように全画面で起動", "ゲーム本体と英語版のシェルを端末へキャッシュ", "ランキング設定はキャッシュせず、通信復旧後の既存再送を維持"] },
  { date: "2026.08.01", title: "Tで二つの試走", summary: "最強状態と初期状態を切り替えて、好きな階から検証できます。", details: ["タイトル画面の隅にTだけのテストモード入口を配置", "パスワード入力後は全職業をテスト選択可能", "最強状態と、レベル1・初期装備で階層ジャンプする初期状態を追加", "テストモードの終了でも50階・80階の職業解放を記録"] },
  { date: "2026.08.01", title: "深層職、解禁", summary: "50階の侍と80階の錬金術師を追加しました。", details: ["50階到達で一撃と見切りを使う侍を解放", "80階到達で爆薬と回復を錬成する錬金術師を解放", "解放条件、職業技、戦闘演出、日英表示、難易度計測を接続", "既存Run v3・Meta v2の保存形式は維持"] },
  { date: "2026.07.31", title: "倒れた後の一手", summary: "死因、墓、依頼、熟練度を次の冒険へつなげました。", details: ["死亡時に敵の予告と死因に応じた次回の助言を表示", "墓の階と回収候補、地下依頼の進行、次の称号までの熟練度を確認可能", "終了結果をランキング画面の上部とタイトル画面へ表示", "Run v3・Meta v2のセーブ形式とランキング送信値は変更なし"] },
  { date: "2026.07.26", title: "黄金の宝箱、静かな洞窟", summary: "探索の宝箱と戦闘背景を磨き直しました。", details: ["宝箱を金縁・木板・鍵穴のあるCSSドット絵へ刷新", "地域の光を薄く反映しながら、どの階でも見つけやすい共通デザインに統一", "通常戦闘と全地域の戦闘背景から中央の縦線を削除", "宝箱の中身、抽選率、開封処理、戦闘数値、セーブ形式は変更なし"] },
  { date: "2026.07.25", title: "地下への言葉、帰還への一呼吸", summary: "英語版を全画面へ広げ、ボス後の帰還誤操作を防止。", details: ["英語専用URL /en/ を追加し、探索、戦闘、商店、図鑑、ランキング、案内を英語表示へ対応", "100アイテム、100体の魔物、10地域、10体の階層主を安定IDから英語名・攻略文へ変換", "ボス撃破後は「さらに深く潜る」を主操作に変更", "帰還は副操作を押した後、冒険終了とランキング登録を示す最終確認が必要"], en:{title:"English Edition",summary:"Core exploration, combat, shops, archives, rankings, and all 100 floors are now playable in English.",details:["Switch JP / EN without changing save data.","Open /en/ to start in English.","Continue Deeper is the primary milestone action; returning requires confirmation."]} },
  { date: "2026.07.25", title: "十景、地の底まで", summary: "10階ごとに景色と音が移り変わる地下へ。", details: ["苔むす入口、赤錆坑道、水没回廊、紫晶脈、白骨墓廊、焔脈炉、氷哭洞、呪祭壇、星無き淵、奈落王城を追加", "地図の岩・床・小物・光・戦闘背景を10地域それぞれの素材感へ変更", "探索、通常戦闘、階層主、商店の既存主旋律を保ちながら、地域ごとに音域・音色・対旋律・低音を変化", "深層で音数が増えても急に大音量にならないよう発音密度を均衡し、強い効果音の上限も統一"] },
  { date: "2026.07.25", title: "刃と盾、その一拍", summary: "行動の姿とHP変化を、攻撃が当たる瞬間へ同期。", details: ["攻撃、防御、魔法、治療、爆裂石、逃走をコマンドIDから正しく描き分け", "防御や鉄壁で剣を振らず、盾を構える姿へ統一", "僧侶の治療と回復薬は道具使用、賢者の大治療と雷撃は詠唱、爆裂石は投擲へ変更", "敵と味方のHP表示を、それぞれの攻撃が着弾する瞬間へ遅延"] },
  { date: "2026.07.25", title: "三万六千の地下行", summary: "全職業と三つの装備方針で難易度を再計測。", details: ["6職業、攻撃・防御・継戦の3ビルド、初見・予告活用を合計36,000走", "100階到達は初見3.84%、予告活用13.13%で目標帯内", "全職業が50階へ到達可能な結果を確認", "目標内のため、敵攻撃力・回復量・商店価格は今回は変更なし"] },
  { date: "2026.07.25", title: "逃げ切った先に一歩を", summary: "逃走直後に同じ敵と再戦する挙動を修正。", details: ["通常の逃走成功時と煙玉使用時に、相手を同じ階の離れた通路へ戻す", "敵は消滅・討伐扱いにならず、探索を続ければ後から再遭遇可能", "他の敵の位置と冒険セーブはそのまま維持"] },
  { date: "2026.07.25", title: "道具袋に八つの切り札", summary: "未接続だった消耗品を宝箱と戦闘へ追加。", details: ["万能薬、解呪札、止血布で状態異常に対処し、星蜜でMPを回復", "火炎瓶、氷結札、雷鳴玉は敵の弱点・耐性・反射を受ける属性攻撃", "煙玉は階層主以外から確実に逃走可能", "道具袋は合計5個まで。効果のない状況では理由を表示して消費しない"] },
  { date: "2026.07.25", title: "装備に戦い方を", summary: "装備の特殊効果と比較表示を実戦へ接続。", details: ["武器・防具・装飾品を共通アイテムデータから生成し、一覧と実際の能力を統一", "吸血、会心、防御反撃、MP循環、状態耐性、瀕死強化の6効果を戦闘へ追加", "商店と持ち物で現在装備との差、能力、特殊効果を確認可能", "入手したアイテムだけ詳細効果が判明する収集記録を端末へ追加"] },
  { date: "2026.07.24", title: "言葉の切替口を追加", summary: "英語対応へ向け、言語切替と翻訳の土台を整備。", details: ["端末言語を判定し、左上から日本語・英語をいつでも切替可能", "開始画面、職業、地下依頼、主要戦闘コマンドを翻訳キーから表示", "未翻訳文は日本語へ戻し、翻訳漏れで操作不能にならない設計", "旧セーブ内の日本語地下依頼を言語非依存IDへ自動移行"] },
  { date: "2026.07.23", title: "百の魔物に読み合いを", summary: "21〜100階と全階層主に、それぞれの攻略判断を追加。", details: ["残り15素体へ毒糸、盾壁、MP吸収、守備貫通、三連撃、魔法反射、再生、瀕死狩りなどの固有能力を実装", "通常・凶暴・呪染・深淵で行動パターン、弱点、耐性、状態異常が変化", "30〜100階の階層主へHP半分後の別パターンと固有能力を追加", "既存の図鑑IDと冒険セーブを保持しながら、深層の敵抽選を4変異対応へ変更"] },
  { date: "2026.07.22", title: "魔物に攻略法を", summary: "1〜20階の敵が、数字ではなく行動で変わるように。", details: ["洞ミミズから深層の目まで10種へ、分裂・吸血・金貨盗み・甲殻・炎吸収などの固有能力を実装", "弱点1.35倍、耐性0.55倍と、敵の防御中に攻撃が軽減される仕組みを追加", "10階・20階の階層主へ固定行動とHP半分後の別パターンを追加", "図鑑は遭遇、1体、3体、5体討伐で情報が段階的に増える方式へ変更"] },
  { date: "2026.07.22", title: "最初の十歩を案内", summary: "予告・防御・回復を遊びながら覚えられるように。", details: ["初回だけ、移動・敵予告・強攻撃への防御・状態異常・回復を場面に合わせて案内", "スマートフォンとPCで操作説明を自動切替し、案内はいつでも終了・再表示可能", "状態異常の残りターン・効果・解除方法と、使えない技や道具の理由を画面へ表示"] },
  { date: "2026.07.22", title: "宝石の生命計", summary: "HP・MP表示を短く、見やすく刷新。", details: ["ステータスと戦闘画面のHP・MPを10分割の宝石ゲージへ変更", "HPとMPを横並びにして、各ゲージを従来の約半幅へ圧縮", "残量端数の部分点灯、低HP時の赤い明滅、数値表示を維持"] },
  { date: "2026.07.22", title: "総合ランキングへ統一", summary: "すべての挑戦をひとつの順位表に。", details: ["週間ランキングを一旦休止し、地下ランキングを総合順位へ統一", "タイトル画面も総合上位3名を表示", "既存の終了記録と今回行の点滅表示はそのまま維持"] },
  { date: "2026.07.22", title: "冒険の復旧路", summary: "セーブと終了記録を守る仕組みを強化。", details: ["壊れた冒険セーブを隔離し、ひとつ前の正常な状態から復元", "表示エラー時に黒画面で止まらず、復旧方法を選択可能", "通信できない終了記録は端末へ保留し、次回接続時に自動送信"] },
  { date: "2026.07.21", title: "記録は自動で刻まれる", summary: "終了後、今回の順位へそのまま移動。", details: ["死亡・中断・帰還・踏破の通常プレイ結果を自動でランキングへ記録", "終了直後は週間ランキングを開き、今回の行を黄色く点滅表示", "テストモードだけはランキング対象外のまま"] },
  { date: "2026.07.21", title: "地下の看板", summary: "タイトルロゴを新しくしました。", details: ["左上の文字タイトルを、宝石を散りばめたロゴに置き換え", "洞窟の冒険イラストはそのまま残し、入口の看板として表示"] },
  { date: "2026.07.20", title: "記録の掲示板", summary: "週間TOP3と更新履歴を追加。", details: ["タイトル画面で今週の上位3名を確認可能", "地下ランキングから週間・総合の全順位を閲覧可能", "商店の満杯時購入を分かりやすく制限"] },
  { date: "2026.07.19", title: "地下ランキング", summary: "到達記録を任意で共有できるように。", details: ["死亡・帰還・踏破後に公開名を選んで記録", "テストモードと途中放棄はランキング対象外"] },
  { date: "2026.07.19", title: "探索の手ざわり", summary: "タップ移動とキーボード操作を改善。", details: ["マスをタップして探索可能", "矢印キー / WASD と戦闘ショートカットに対応"] },
];
