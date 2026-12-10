// Two demo challenges for the M1 preview. They are replaced by the content pipeline (content/*.yaml) in M2.
export const DEMO_CHALLENGES = [
  {
    id: 'demo-broken-calculator',
    type: 'fix_bug',
    title: { en: 'The Broken Calculator', zh: '坏掉的计算器' },
    story: {
      en: "Mia's program should add two numbers. But when she types 3 and 4, it says 34! Fix the program so it adds.",
      zh: '米娅的程序应该把两个数相加。可是她输入 3 和 4 时，它却显示 34！请修好这个程序，让它做加法。',
    },
    tip: {
      en: 'Press Run and type 3, then 4. Then press "Check my answer" to run the tests.',
      zh: '点击“运行”，输入 3，再输入 4。然后点击“检查答案”来运行测试。',
    },
    starter: 'a = input("First number: ")\nb = input("Second number: ")\nprint(a + b)\n',
    tests: [
      { kind: 'stdout', stdin: '3\n4\n', expect_stdout: '7\n', visible: true },
      { kind: 'stdout', stdin: '10\n5\n', expect_stdout: '15\n', visible: true, tags_on_fail: ['io.input_is_str'] },
      { kind: 'stdout', stdin: '0\n0\n', expect_stdout: '0\n', tags_on_fail: ['io.input_is_str'] },
    ],
  },
  {
    id: 'demo-double-it',
    type: 'write_function',
    title: { en: 'Double It', zh: '翻倍' },
    story: {
      en: 'Write a function double(n) that gives back n times 2. For example, double(5) should give back 10, the number, not the text "10".',
      zh: '编写一个函数 double(n)，返回 n 乘以 2 的结果。例如，double(5) 应该返回数字 10，而不是文字 "10"。',
    },
    tip: {
      en: 'Turn on "Show types" and Run to see what your function really gives back.',
      zh: '打开“显示类型”，再点击“运行”，看看你的函数真正返回的是什么。',
    },
    starter: 'def double(n):\n    # your code here\n    pass\n\n\nprint(double(5))\n',
    tests: [
      { kind: 'call', fn: 'double', args: [5], expect: 10, visible: true },
      { kind: 'call', fn: 'double', args: [0], expect: 0, visible: true },
      { kind: 'call', fn: 'double', args: [-3], expect: -6, tags_on_fail: ['func.print_not_return'] },
      { kind: 'call', fn: 'double', args: [21], expect: 42, tags_on_fail: ['types.quoted_number'] },
    ],
  },
];

export const findDemo = (id) => DEMO_CHALLENGES.find((c) => c.id === id);
