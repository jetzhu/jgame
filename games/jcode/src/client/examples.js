// Example programs for the playground: small, complete programs a kid can run and then change ("remix").
// Each uses only what Khan's Python course covers by its first units (print, input, variables, if, loops,
// random, functions), with comments that suggest what to change. Code comes in English and Chinese; the Python
// names stay in English in both.

export const EXAMPLES = [
  {
    id: 'hello',
    title: { en: 'Hello, you', zh: '你好，你是谁' },
    code: {
      en: `name = input("What is your name? ")
print("Hi", name)

age = input("How old are you? ")
print(age, type(age))
`,
      zh: `name = input("你叫什么名字？")
print("你好", name)

age = input("你几岁了？")
print(age, type(age))
`,
    },
  },
  {
    id: 'dice',
    title: { en: 'Dice roller', zh: '掷骰子' },
    code: {
      en: `import random

# Try it: change 3 to roll more dice, or 6 to make a 20-sided die.
total = 0
for roll in range(3):
    die = random.randint(1, 6)
    print("You rolled a", die)
    total = total + die

print("Total:", total)
if total >= 15:
    print("Lucky roll!")
`,
      zh: `import random

# 试试看：把 3 改大，多掷几个骰子；把 6 改成 20，就变成 20 面骰子。
total = 0
for roll in range(3):
    die = random.randint(1, 6)
    print("你掷出了", die)
    total = total + die

print("总共：", total)
if total >= 15:
    print("手气真好！")
`,
    },
  },
  {
    id: 'guess',
    title: { en: 'Guess my number', zh: '猜数字' },
    code: {
      en: `import random

secret = random.randint(1, 20)
tries = 0
print("I'm thinking of a number from 1 to 20.")

guess = 0
while guess != secret:
    guess = int(input("Your guess: "))
    tries = tries + 1
    if guess < secret:
        print("Higher!")
    elif guess > secret:
        print("Lower!")

print("You got it in", tries, "tries!")
# Try it: make the number go up to 100, or give only 5 tries.
`,
      zh: `import random

secret = random.randint(1, 20)
tries = 0
print("我想了一个 1 到 20 之间的数。")

guess = 0
while guess != secret:
    guess = int(input("你猜是几？"))
    tries = tries + 1
    if guess < secret:
        print("再大一点！")
    elif guess > secret:
        print("再小一点！")

print("猜对了！你用了", tries, "次。")
# 试试看：把范围改到 100，或者只给 5 次机会。
`,
    },
  },
  {
    id: 'times',
    title: { en: 'Times table', zh: '乘法表' },
    code: {
      en: `number = int(input("Which times table? "))

for i in range(1, 11):
    print(i, "x", number, "=", i * number)

# Try it: go up to 12, or print every table from 1 to 5.
`,
      zh: `number = int(input("你想看几的乘法表？"))

for i in range(1, 11):
    print(i, "x", number, "=", i * number)

# 试试看：一直算到 12，或者把 1 到 5 的乘法表都打出来。
`,
    },
  },
  {
    id: 'story',
    title: { en: 'Silly story', zh: '搞笑小故事' },
    code: {
      en: `animal = input("An animal: ")
food = input("A food: ")
number = input("A number: ")

print("Once upon a time, a hungry " + animal + " found " + number + " bowls of " + food + ".")
print("The " + animal + " ate them all and said: 'More " + food + ", please!'")
# Try it: ask for a place and a color, and add them to the story.
`,
      zh: `animal = input("一种动物：")
food = input("一种食物：")
number = input("一个数字：")

print("从前，一只饿坏了的" + animal + "发现了" + number + "碗" + food + "。")
print(animal + "全都吃光了，还说：“再来点" + food + "吧！”")
# 试试看：再问一个地点和一种颜色，把它们也写进故事里。
`,
    },
  },
  {
    id: 'rps',
    title: { en: 'Rock, paper, scissors', zh: '石头剪刀布' },
    code: {
      en: `import random

def winner(me, computer):
    if me == computer:
        return "It's a tie!"
    if (me == "rock" and computer == "scissors") or (me == "paper" and computer == "rock") or (me == "scissors" and computer == "paper"):
        return "You win!"
    return "The computer wins!"

me = input("rock, paper or scissors? ")
computer = random.choice(["rock", "paper", "scissors"])
print("The computer picked", computer)
print(winner(me, computer))
# Try it: play 3 rounds with a for loop and keep score.
`,
      zh: `import random

def winner(me, computer):
    if me == computer:
        return "平局！"
    if (me == "石头" and computer == "剪刀") or (me == "布" and computer == "石头") or (me == "剪刀" and computer == "布"):
        return "你赢了！"
    return "电脑赢了！"

me = input("石头、剪刀还是布？")
computer = random.choice(["石头", "剪刀", "布"])
print("电脑出了", computer)
print(winner(me, computer))
# 试试看：用 for 循环玩 3 局，并且记分。
`,
    },
  },
  {
    id: 'countdown',
    title: { en: 'Rocket countdown', zh: '火箭倒计时' },
    code: {
      en: `start = 10

for n in range(start, 0, -1):
    print(n, "..." * n)

print("Liftoff! 🚀")
# Try it: count down from 20, or count only the even numbers.
`,
      zh: `start = 10

for n in range(start, 0, -1):
    print(n, "..." * n)

print("点火，起飞！🚀")
# 试试看：从 20 开始倒数，或者只数双数。
`,
    },
  },
];

export const exampleById = (id) => EXAMPLES.find((e) => e.id === id) || null;

/** An example's code in this language (English if it has no translation). */
export const exampleCode = (id, locale) => {
  const e = exampleById(id);
  return e ? (e.code[locale] ?? e.code.en) : null;
};
