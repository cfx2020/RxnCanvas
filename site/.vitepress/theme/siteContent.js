export const repository = 'https://github.com/cfx2020/RxnCanvas'
export const betaVersion = '0.2.2'

export const siteContent = {
  zh: {
    meta: {
      title: 'RxnCanvas · 计算化学反应路径工作台',
      description: '导入计算输出，组装反应路径，核对结构与能量，并导出可继续编辑的图表。'
    },
    header: {
      home: 'RxnCanvas 首页',
      nav: '主导航',
      github: 'GitHub 仓库',
      demo: '工作台',
      workflow: '工作流',
      formats: '文件格式',
      privacy: '本地优先',
      docs: '文档',
      menu: '打开菜单',
      close: '关闭菜单',
      language: '切换到英文',
      light: '切换到浅色模式',
      dark: '切换到深色模式'
    },
    film: {
      title: 'RxnCanvas 宣传片',
      play: '观看宣传片',
      download: '下载视频文件'
    },
    preview: {
      title: '工作台预览',
      canvas: '反应画布',
      table: '能量表',
      comparison: '路径对照',
      structures: '结构检查',
      views: {
        'workbench-path': ['全景', '反应路径全景，展示结构节点、参与物和分支连线'],
        'source-inspection': ['文件来源', '选中画布节点，查看关联的计算输出文件'],
        'energy-table': ['相对能量', '能量表中以选定结构为基准的相对能量'],
        'energy-absolute': ['绝对能量', '能量表中各结构的绝对能量与校正项'],
        'path-comparison': ['结构对照', '两条反应路径的能量曲线与对应的二维结构'],
        'path-branches': ['路径分支', '路径分叉处的能量曲线与备选分支'],
        'structure-inspection': ['结构检查', '上排并列显示手绘二维结构，下排显示由计算坐标生成的三维模型']
      },
      swipe: '左右滑动',
      expand: '放大查看',
      zoom: '查看细节',
      fit: '适合窗口',
      close: '关闭预览'
    },
    workflow: [
      ['导入结果', '读取计算输出，核对结构和来源文件。'],
      ['连接路径', '把结构拖入画布，连接各个反应步骤。'],
      ['比较能量', '设定能量零点，对照不同分支的能垒。'],
      ['导出图表', '把路径图带到 ChemDraw，或在 Excel 里复核数据。']
    ],
    formats: {
      input: '导入格式',
      limits: '解析范围与限制',
      experimental: '实验性',
      basic: '基础支持',
      output: '导出结果',
      png: '反应路径能量图',
      cdxml: '可在 ChemDraw 中编辑的结构与连线',
      xlsx: '含相对能量、绝对能量和来源的工作簿',
      chart: '从工作台导出的多路径相对自由能曲线图',
      local: '项目保存在本机',
      detail: '图谱、原始计算文件和图片一起保存在一个 .rxncanvas 文件里。无需注册，解析和编辑都在本机完成。'
    },
    download: {
      title: '下载测试版',
      tagline: ['让计算化学，', '少一点计算，', '多一点化学'],
      guide: 'macOS 安装说明',
      releases: '所有版本'
    },
    footer: { privacy: '隐私政策', license: '许可协议', back: '回到顶部' }
  },
  en: {
    meta: {
      title: 'RxnCanvas · Reaction pathway workbench',
      description: 'Build reaction pathways from calculation outputs, compare structures and energies, and export editable figures and tables.'
    },
    header: {
      home: 'RxnCanvas home',
      nav: 'Main navigation',
      github: 'GitHub repository',
      demo: 'Workbench',
      workflow: 'Workflow',
      formats: 'File formats',
      privacy: 'Local first',
      docs: 'Docs',
      menu: 'Open menu',
      close: 'Close menu',
      language: 'Switch to Chinese',
      light: 'Use light mode',
      dark: 'Use dark mode'
    },
    film: {
      title: 'RxnCanvas film',
      play: 'Watch the film',
      download: 'Download video'
    },
    preview: {
      title: 'Workbench preview',
      canvas: 'Canvas',
      table: 'Energies',
      comparison: 'Pathways',
      structures: 'Structures',
      views: {
        'workbench-path': ['Overview', 'Full pathway with molecular structures, participating species and branches'],
        'source-inspection': ['Sources', 'Calculation files linked to a selected structure on the canvas'],
        'energy-table': ['Relative', 'Relative energies with respect to the selected reference structure'],
        'energy-absolute': ['Absolute', 'Absolute energies and corrections for each structure'],
        'path-comparison': ['Structures', 'Energy profiles for two pathways alongside the corresponding 2D structures'],
        'path-branches': ['Branches', 'Energy profiles with alternative branches in the pathway inspector'],
        'structure-inspection': ['Structures', 'Hand-drawn 2D structures above the 3D models built from calculated coordinates']
      },
      swipe: 'Swipe',
      expand: 'Enlarge preview',
      zoom: 'Zoom in',
      fit: 'Fit to window',
      close: 'Close preview'
    },
    workflow: [
      ['Import results', 'Check structures against their original calculation files.'],
      ['Build a pathway', 'Drag structures onto the canvas and connect reaction steps.'],
      ['Compare energies', 'Set a reference and compare barriers across branches.'],
      ['Export figures', 'Edit the pathway in ChemDraw or review the data in Excel.']
    ],
    formats: {
      input: 'Import formats',
      limits: 'Parser coverage and limits',
      experimental: 'Experimental',
      basic: 'Basic support',
      output: 'Export formats',
      png: 'Reaction energy profiles',
      cdxml: 'Structures and connections editable in ChemDraw',
      xlsx: 'Relative and absolute energies with source files',
      chart: 'Exported Gibbs free energy profiles for two reaction pathways',
      local: 'Your project stays on your computer',
      detail: 'A single .rxncanvas file holds the diagram, source files and images. Parsing and editing run locally, with no account required.'
    },
    download: {
      title: 'Download beta',
      tagline: ['Computational chemistry. ', 'Less calculation, ', 'more chemistry.'],
      guide: 'macOS installation guide',
      releases: 'All releases'
    },
    footer: { privacy: 'Privacy', license: 'License', back: 'Back to top' }
  }
}
