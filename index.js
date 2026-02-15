const db = require('./dbConfig')
const path = require('path')
const bodyParser = require('body-parser')
const cors = require('cors')
const bcrypt = require('bcrypt')
const express = require('express')
const nodemail = require('nodemailer')
const jwt = require('jsonwebtoken')
const fs=require('fs')


const encrypt = require('./cryptoHelper').encrypt
const multer = require('multer')
const moment = require('moment')
const Stripe = require('stripe');
const app = express()


app.use(express.json())
app.use(cors())
app.use(express.urlencoded({ extended: true }));
app.use('/upload', express.static(path.join(__dirname, 'upload')));
// let folder=path.join(__dirname,"upload")
// console.log(folder)
//  app.use(express.static(folder))    
let saltRounds = 10
let otpStorage = {}
let scretkey = "myprojectcode"
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
app.post('/create-payment-intent', async (req, res) => {
    const { amount } = req.body;

    try {
        const paymentIntent = await stripe.paymentIntents.create({
            amount: amount * 100,
            currency: 'inr',
            payment_method_types: ['card'],
        });

        res.send({
            clientSecret: paymentIntent.client_secret,
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

//email Configuration
const transporter = nodemail.createTransport({
    service: "gmail",
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    },
    tls: {
        rejectUnauthorized: false
    }
})

//cityList
app.get('/citylist', (req, res) => {
    const sqlQuery = "select * from city";
    db.query(sqlQuery, (err, result) => {
        if (err) return res.status(500).json("DataBase Issue")
        else return res.status(200).json(result)
    })

})

app.get('/category', (req, res) => {
    const sqlQuery = "select * from category";
    db.query(sqlQuery, (err, result) => {
        if (err) return res.status(500).json("DataBase Issue")
        else return res.status(200).json(result)
    })

})

//User Registartion
app.post('/userRegister', async (req, res) => {
    const { firstName, lastName, email, city, password } = req.body

    console.log("Entered user route")

    const existingUser = "select * from userreg where  email=?"
    db.query(existingUser, [email], async (error, result) => {
        //find Existing User
        if (result.length > 0) {
            return res.status(400).json({ message: "User Already Exist" })
        }
        else {
            //generate 6 digit OTP
            const otp = Math.floor(100000 + Math.random() * 900000);
            console.log(otp)
            otpStorage[email] = { otp, expiresAt: Date.now() + 2 * 60 * 1000, userData: { firstName, lastName, email, city, password } }
            //sending email
            const mailOptions = {
                from: process.env.EMAIL_USER,
                to: email,
                subject: "Your OTP Code",
                text: `Your OTP is ${otp}. It is valid for 2 minutes.`,
            };
            await transporter.sendMail(mailOptions)
            res.status(200).json({ message: "OTP sent successfully" });
        }
    })

})

app.post('/verifyOtp', (req, res) => {
    let { otp, emailid } = req.body;
    if (!otpStorage[emailid]) {
        return res.status(400).json({ message: "OTP not Requested" });
    }

    //4.12+2=4.14<4.18
    if (otpStorage[emailid].expiresAt < Date.now()) {
        delete otpStorage[emailid];
        return res.status(400).json({ message: "OTP Expired" });
    }
    if (otpStorage[emailid].otp == otp) {
        const { firstName, lastName, city, password } = otpStorage[emailid].userData;

        const sqlQuery = "INSERT INTO userreg (firstName, lastName, email, cityid, password) VALUES (?, ?, ?, ?, ?)";

        bcrypt.hash(password, saltRounds, (err, hash) => {
            if (err) {
                console.log(err);
                return res.status(500).json({ message: "Hashing Error" });
            }

            db.query(sqlQuery, [firstName, lastName, emailid, city, hash], (err) => {
                if (err) {
                    console.log(err);
                    return res.status(500).json({ message: "Database Error" });
                }

                // OTP used, clean up
                delete otpStorage[emailid];

                return res.status(200).json({ message: "OTP verified, user registered successfully" });
            });
        });
    } else {
        return res.status(400).json({ message: "Invalid OTP" });
    }

})


let genratetoekn = (userid, userrole) => {
    return jwt.sign({ userid, userrole }, scretkey, { expiresIn: '1h' })
}
//userlogin
app.post('/userLogin', async (req, res) => {
    let { email, password } = req.body
    console.log(req.body)
    let sqlQuery = "select * from  userreg where email=?"
    db.query(sqlQuery, [email], async (err, result) => {
        console.log("result", result)
        if (err) return res.status(500).json({ message: "DataBase Error" })
        if (result.length == 0) return res.status(404).json({ message: "User Not Found" })
        else {
            let user = result[0]

            let checkpwd = await bcrypt.compare(password, user.password)
            if (!checkpwd) {
                return res.status(404).json({ message: "Invalid Paword" })
            }

            let token = genratetoekn(user.userid, user.role)
            console.log("token", token)


            res.status(200).json({ token, role: user.role });

        }

    })

})

//forgotpasword
app.post('/forgotpwd', (req, res) => {
    let { email } = req.body
    existingUser = "select * from userreg where email=?"

    db.query(existingUser, [email], async (error, result) => {
        //find Existing User
        if (result.length > 0) {
            let user = result[0]
            let ecncrptkey = encrypt(user.userid.toString())

            let resetLink = `http://localhost:5173/resetLink/?userid=${encodeURIComponent(ecncrptkey)}`
            const mailOptions = {
                from: process.env.EMAIL_USER,
                to: email,
                subject: "Password Reset",
                html: `<p>Hello ${user.firstName},</p>
                   <p>Click below to reset your password:</p>
                   <a href="${resetLink}">Reset Password</a>
                   <p>This link will expire in 15 minutes.</p>`
            };

            await transporter.sendMail(mailOptions);
            res.status(200).json({ message: "Reset link sent to email." });
        }
        else {
            return res.status(404).json({ message: "User Not Found" })
        }
    })
})


app.post('/admiLogin', async (req, res) => {
    let { email, password } = req.body

    let sqlQuery = "select * from  tbladmin where email=? and password=?"
    db.query(sqlQuery, [email, password], async (err, result) => {
        if (err) return res.status(500).json({ message: "DataBase Error" })
        if (result.length == 0) return res.status(404).json({ message: "User Not Found or Invalid Pasword" })
        else {
            let user = result[0]


            let token = genratetoekn(user.adminid, user.role)
            console.log("token", token)



            res.status(200).json({ token, role: user.role });

        }

    })

})

const verifyToken = async (req, res, next) => {
    console.log(req.headers.authorization)
    let token = req.headers.authorization.split(" ")[1]
    console.log(token)
    if (!token) return res.status(401).json({ error: "Unauthorized" })

    jwt.verify(token, scretkey, (err, decode) => {
        if (err) return res.status(403).json({ error: "Invalid Token" })
        else {
            req.user = decode
            next()
        }
    })
}
const authorizeRoles = roles => async (req, res, next) => {
    console.log(req.user)
    if (!roles.includes(req.user.userrole)) return res.status(403).json({ error: "Access Denied" })
    next()
}



app.put('/resetPassword/:id', (req, res) => {
    const userid = req.params.id
    const { password } = req.body

    bcrypt.hash(password, saltRounds, (err, hash) => {
        let sqlqury = "update userreg set password=? where userid=?";

        db.query(sqlqury, [hash, userid], (err) => {
            if (err) res.status(500).json({ error: "Database Denied" })
            else res.status(200).json({ message: "Password Reset" })
        })
    })


})
// app.get('/productDisplay', verifyToken, authorizeRoles(["User"]), async (req, res) => {
//     res.json("helloooooo")
// })

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, './upload')
    },
    filename: function (req, file, cb) {
        const stringval = "ecompro_image"
        const extension = path.extname(file.originalname);
        const datetime = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
        const randomNum = Math.floor(Math.random() * 1000000);
        const uniqueFilename = `${stringval}_${datetime}_${randomNum}${extension}`;
        // const uniqueSuffix = moment().format("YYYYMMDD_HHmmss") + "_" + file.originalname;
        cb(null, uniqueFilename)
    }
})
console.log(storage)

const upload = multer({ storage: storage })

app.post('/addProducts', verifyToken, authorizeRoles(["admin"]), upload.array("images"), async (req, res) => {
    console.log(req.user)
    console.log(req.body)

    let { pname, price, model, categoeryid } = req.body
    const imagename = req.files.map(file => file.filename);
    console.log("imagename", imagename);
    let sqlquery = "insert into products( productsname, price, model, catgoeryid) values (?,?,?,?)"


    db.query(sqlquery, [pname, price, model, categoeryid], (err, result) => {
        if (err) return res.status(500).json("DataBase Issue")
        else {
            let pid = result.insertId;

            let data = imagename.map((imgname) => [pid, imgname])
            let imgqry = "insert into productimage ( pid, imagepath) values ?"


            db.query(imgqry, [data], (err) => {
                if (err) return res.status(500).json("DataBase Issue")
                else res.status(200).json({ message: "Product Added" })
            })


        }
    })

})

app.get('/allproducts', (req, res) => {
    let sqlQuery = ` SELECT 
                p.productsid,
                p.productsname,
                p.price,
                p.model,
                c.catgoeryid,
                c.categoeryname,
                i.imagepath
            FROM 
                products p
            INNER JOIN 
                category c ON p.catgoeryid = c.catgoeryid
            INNER JOIN 
                (
                    SELECT 
                        MIN(imageid) as imageid, pid 
                    FROM productimage 
                    GROUP BY pid
                ) firstimg ON p.productsid = firstimg.pid
            INNER JOIN 
                productimage i ON i.imageid = firstimg.imageid;`

    db.query(sqlQuery, (err, result) => {
        if (err) {
            console.log(err)
            return res.status(500).json({ messsage: "Database Error" })
        }
        else  res.status(200).json(result);
    })
})

app.put('/updateproduct/:id', (req, res) => {
  const { productsname, price, model, catgoeryid } = req.body;
  const id = req.params.id;

  const sql = `UPDATE products SET productsname=?, price=?, model=?, catgoeryid=? WHERE productsid=?`;
  db.query(sql, [productsname, price, model, catgoeryid, id], (err, result) => {
    if (err) return res.status(500).json({ message: 'Update failed' });
    res.json({ message: 'Product updated successfully' });
  });
});

// GET /productimages/:pid
app.get('/productimages/:pid', (req, res) => {
  const pid = req.params.pid;
  const sql = 'SELECT * FROM productimage WHERE pid = ?';
  db.query(sql, [pid], (err, result) => {
    if (err) {
      console.error('Error fetching images:', err);
      return res.status(500).json({ message: 'Database error' });
    }
    res.json(result);
  });
});
// PUT /updateproductimage/:imageid
app.put('/updateproductimage/:imageid', upload.single('image'), (req, res) => {
  const imageid = req.params.imageid;

  if (!req.file) {
    return res.status(400).json({ message: 'No image uploaded' });
  }

  // Step 1: Get old image path
  const getQuery = 'SELECT imagepath FROM productimage WHERE imageid = ?';
  db.query(getQuery, [imageid], (err, result) => {
    if (err) {
      console.error('Error fetching old image:', err);
      return res.status(500).json({ message: 'Database error' });
    }

    if (result.length === 0) {
      return res.status(404).json({ message: 'Image not found' });
    }

    const oldImage = result[0].imagepath;
    const newImage = req.file.filename;

    // Step 2: Update imagepath in DB
    const updateQuery = 'UPDATE productimage SET imagepath = ? WHERE imageid = ?';
    db.query(updateQuery, [newImage, imageid], (err2, result2) => {
      if (err2) {
        console.error('Error updating image path:', err2);
        return res.status(500).json({ message: 'Update failed' });
      }

      // Step 3: Delete old file from disk
      const oldImagePath = path.join(__dirname, 'upload', oldImage);
      fs.unlink(oldImagePath, (fsErr) => {
        if (fsErr && fsErr.code !== 'ENOENT') {
          console.error('Error deleting old image file:', fsErr);
        }
        // Return success response
        res.json({ message: 'Image updated successfully', imagepath: newImage });
      });
    });
  });
});


app.get('/allcatgoys', (req, res) => {
    let sqlQuery = `	SELECT DISTINCT c.categoeryname FROM products as p inner join category  as c
		on p.catgoeryid=c.catgoeryid `;
    db.query(sqlQuery, (err, result) => {
        if (err) {
            console.log(err)
            return res.status(500).json({ messsage: "Database Error" })
        }
        else res.json(result)
    })
})

app.get('/displayProducts', (req, res) => {
    let sqlqury = `
            SELECT 
                p.productsid,
                p.productsname,
                p.price,
                p.model,
                c.catgoeryid,
                c.categoeryname,
                i.imagepath
            FROM 
                products p
            INNER JOIN 
                category c ON p.catgoeryid = c.catgoeryid
            INNER JOIN 
                (
                    SELECT 
                        MIN(imageid) as imageid, pid 
                    FROM productimage 
                    GROUP BY pid
                ) firstimg ON p.productsid = firstimg.pid
            INNER JOIN 
                productimage i ON i.imageid = firstimg.imageid;
        `;

    db.query(sqlqury, (err, result) => {
        if (err) {
            res.status(500).json({ message: "Database Issue" });
        } else {
            res.status(200).json(result);
        }
    });
});

app.post('/addtocartlogin', verifyToken, authorizeRoles(["User"]), (req, res) => {
    const cart = req.body.cart;
    const userId = req.user.userid;
    const values = cart.map(item => [
        userId,
        item.productsid,


        item.qunatity
    ]);


    const query = `
      INSERT INTO cart (
        user_id, product_id,quantity
      ) VALUES ?
    
    `;

    db.query(query, [values], (err) => {
        if (err) { console.log(err) }
        else res.status(200).json({ mesage: "Add to Cart" })

    });
})

app.post('/addtocart', verifyToken, authorizeRoles(["User"]), (req, res) => {
    const cartItems = req.body;
    const userId = req.user.userid;
    console.log(cartItems)
    if (!Array.isArray(cartItems)) {
        return res.status(400).json({ message: "Invalid cart format" });
    }

    cartItems.forEach(item => {
        const productId = item.productsid;
        const quantity = item.quantity;

        const checkQuery = `SELECT * FROM cart WHERE user_id = ? AND product_id = ?`;

        db.query(checkQuery, [userId, productId], (err, results) => {
            if (err) {
                console.log(err);
                return res.status(500).json({ message: "Database error" });
            }

            if (results.length > 0) {

                const updateQuery = `UPDATE cart SET quantity = quantity + ? WHERE user_id = ? AND product_id = ?`;

                db.query(updateQuery, [quantity, userId, productId], (err, result) => {
                    if (err) {
                        console.log(err);
                        return res.status(500).json({ message: "Failed to update cart" });
                    }
                    console.log("Updated existing product in cart");
                });
            } else {

                const insertQuery = `INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)`;

                db.query(insertQuery, [userId, productId, quantity], (err, result) => {
                    if (err) {
                        console.log(err);
                        return res.status(500).json({ message: "Failed to insert into cart" });
                    }
                    console.log("Inserted new product into cart");
                });
            }
        });
    });

    res.status(200).json({ message: "Cart updated successfully" });
});

app.post('/addtocarts', verifyToken, authorizeRoles(["User"]), (req, res) => {
    const cartItems = req.body;
    const userId = req.user.userid;
    console.log(cartItems)
    if (!Array.isArray(cartItems)) {
        return res.status(400).json({ message: "Invalid cart format" });
    }

    cartItems.forEach(item => {
        const productId = item.productsid;
        const quantity = item.qunatity;

        const checkQuery = `SELECT * FROM cart WHERE user_id = ? AND product_id = ?`;

        db.query(checkQuery, [userId, productId], (err, results) => {
            if (err) {
                console.log(err);
                return res.status(500).json({ message: "Database error" });
            }

            if (results.length > 0) {

                const updateQuery = `UPDATE cart SET quantity = quantity + ? WHERE user_id = ? AND product_id = ?`;


                db.query(updateQuery, [quantity, userId, productId], (err, result) => {
                    if (err) {
                        console.log(err);
                        return res.status(500).json({ message: "Failed to update cart" });
                    }
                    console.log("Updated existing product in cart");
                });
            } else {

                const insertQuery = `INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)`;

                db.query(insertQuery, [userId, productId, quantity], (err, result) => {
                    if (err) {
                        console.log(err);
                        return res.status(500).json({ message: "Failed to insert into cart" });
                    }
                    console.log("Inserted new product into cart");
                });
            }
        });
    });

    res.status(200).json({ message: "Cart updated successfully" });


})


app.get('/getcartProduct', verifyToken, authorizeRoles(["User"]), (req, res) => {
    console.log("HELLOOO")
    let userid = req.user.userid;
    console.log(userid)
    let sqlQuery = `SELECT 
    c.cartid,
    c.quantity,
    c.product_id,
    p.productsname,
    p.price,
    p.model,
    (
      SELECT pi.imagepath 
      FROM productimage pi 
      WHERE pi.pid = p.productsid 
      ORDER BY pi.imageid ASC 
      LIMIT 1
    ) AS imagepath
FROM 
    cart c
JOIN 
    products p ON c.product_id = p.productsid
WHERE 
    c.user_id = ?`
        ;

    db.query(sqlQuery, [userid], (err, result) => {
        if (err) {
            console.log(err)
            return res.status(500).json({ message: "Database Error" })
        }
        else {
            console.log("result", result)
            return res.status(200).json(result)
        }
    })
})
app.post('/removecartitem', verifyToken, authorizeRoles(["User"]), async (req, res) => {
    const userId = req.user.userid;
    const { productid } = req.body;
    let sqlquery = " DELETE FROM cart WHERE user_id = ? AND product_id = ?"
    db.query(sqlquery, [userId, productid], (err) => {
        console.log(err)
        if (err) res.status(500).json({ message: "Databse Issue" })
        else res.status(200).json({ message: "Product Removed From cart" })
    })
});

app.get('/product/view/:pid', (req, res) => {
    const { pid } = req.params;
    const sql = `
      SELECT p.productsid, p.productsname, p.price, p.model, p.catgoeryid, pi.imageid, pi.imagepath
    FROM products p
    LEFT JOIN productimage pi ON p.productsid = pi.pid
    WHERE p.productsid = ?
    `;

    db.query(sql, [pid], (err, results) => {
        if (err) return res.status(500).json({ error: 'Database error' });

        if (results.length === 0) return res.status(404).json({ error: 'Product not found' });

        // Group images under product
        const { productsname, price, model, catgoeryid } = results[0];
        const images = results.map(row => ({
            imageid: row.imageid,
            imagepath: row.imagepath,
        }));

        res.json({
            pid,
            productsname,
            price,
            model,
            catgoeryid,
            images,
        });
    });
});

app.post('/placeorder', verifyToken, authorizeRoles(["User"]), (req, res) => {
    let userId = req.user.userid;

    const {
        billing_number,
        payment_mode,
        total_amount,
        order_date,
        delivery_status,
        payment_status,
        area,
        city,
        landmark,
        zipcode,
        cartItems
    } = req.body;

    console.log("cartItems",cartItems)
    if (!cartItems || !Array.isArray(cartItems) || cartItems.length === 0) {
        return res.status(400).json({ success: false, message: 'Cart is empty.' });
    }

    const orderInsertQuery = `
        INSERT INTO orders (
            userid, billing_number, payment_mode, total_amount,
            order_date, delivery_status, payment_status,
            area, city, landmark, zipcode
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const orderValues = [
        userId, billing_number, payment_mode, total_amount,
        order_date, delivery_status, payment_status,
        area, city, landmark, zipcode
    ];

    // Insert into orders table
    db.query(orderInsertQuery, orderValues, (err, orderResult) => {
        if (err) {
            console.error('Error inserting order:', err);
            return res.status(500).json({ success: false, message: 'Database error inserting order.' });
        }

        const orderid = orderResult.insertId;

        // Build values for order_items insert
        const itemValues = cartItems.map(item => [orderid, item.product_id, item.quantity, item.price]);
        console.log("itemValues",itemValues)
        const itemInsertQuery = `
            INSERT INTO order_items (orderid, productid, quantity, price)
            VALUES ?
        `;

        db.query(itemInsertQuery, [itemValues], (err, itemsResult) => {
            if (err) {
                console.error('Error inserting order items:', err);
                return res.status(500).json({ success: false, message: 'Database error inserting order items.' });
            }

            // After inserting order items, delete from cart
            const deleteCartQuery = `DELETE FROM cart WHERE user_id = ?`;
            db.query(deleteCartQuery, [userId], (err, deleteResult) => {
                if (err) {
                    console.error('Error deleting cart items:', err);
                    return res.status(500).json({ success: false, message: 'Order placed but failed to clear cart.' });
                }

                res.json({ success: true, message: 'Order placed and cart cleared successfully.' });
            });
        });
    });
});


app.get('/api/orders', (req, res) => {
    const sql = 'SELECT billing_number, orderid, payment_status FROM orders';
    db.query(sql, (err, results) => {
        if (err) {
            console.error('DB Error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(results);
    });
});

app.put('/api/update-shipping/:orderid', (req, res) => {
    const { orderid } = req.params;
    const { status } = req.body;

    if (!status) {
        return res.status(400).json({ message: 'Status is required' });
    }

    // Decide the SQL based on whether the status is 'Delivered'
    let sql, params;
    if (status === 'Delivered') {
        sql = 'UPDATE orders SET Shiffing = ?, payment_status = ? WHERE orderid = ?';
        params = [status, 'Paid', orderid];
    } else {
        sql = 'UPDATE orders SET Shiffing = ? WHERE orderid = ?';
        params = [status, orderid];
    }

    db.query(sql, params, (err, result) => {
        if (err) {
            console.error('Error updating shipping status:', err);
            return res.status(500).json({ message: 'Database error' });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Order not found' });
        }

        const msg = status === 'Delivered'
            ? 'Shipping and payment status updated to Delivered/Paid successfully'
            : 'Shipping status updated successfully';

        res.status(200).json({ message: msg });
    });
});

app.get('/productTracking/:id', (req, res) => {
    let billNo = req.params.id;
    
    let sqlQuery = `
    SELECT * FROM orders AS r
    INNER JOIN order_items AS ot ON r.orderid = ot.orderid
    INNER JOIN products AS p ON p.productsid = ot.productid
    INNER JOIN (
      SELECT MIN(imageid) AS imgid, pid FROM productimage GROUP BY pid
    ) AS fistimage ON fistimage.pid = p.productsid
    INNER JOIN productimage AS pi ON pi.imageid = fistimage.imgid
    WHERE r.billing_number = ?;
    `;

    db.query(sqlQuery, [billNo], (err, result) => {
        console.log(result)
        if (err) {
            console.error('Error updating shipping status:', err);
            return res.status(500).json({ message: 'Database error' });
        } else {
            res.status(200).json(result);
        }
    });
});



app.get('/myOrders', verifyToken, authorizeRoles(['User']), (req, res) => {
    const userId = req.user.userid;
    let sqlQuery = `SELECT  total_amount,Shiffing, billing_number, orderid, payment_status FROM orders where  userid=?;
 
  `
    db.query(sqlQuery, [userId], (err, result) => {
        console.log(result)
        if (err) {
            console.error('Error updating shipping status:', err);
            return res.status(500).json({ message: 'Database error' });
        }
        else res.status(200).json(result)
    })
})
app.listen(5000, (err) => {
    if (err) console.log(err)
    else console.log(5000)
})