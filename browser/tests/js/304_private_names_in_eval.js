class A { #x = 1; m() { return eval("this.#x"); } }
console.log(new A().m());
class Base {
  #n = "base";
}
class Sub extends Base {
  #n = "sub";
  read() { return eval("this.#n"); }
}
console.log(new Sub().read());
class Outer {
  #a = "outer a";
  #b = "outer b";
  inner() {
    const self = this;
    class Inner {
      #a = "inner a";
      read() { return eval("[this.#a, self.#b]"); }
    }
    return new Inner().read().join(", ");
  }
}
console.log(new Outer().inner());
class C {
  m() {
    try {
      return eval("this.#nope");
    } catch (e) {
      return e.name;
    }
  }
}
console.log(new C().m());
